import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppConfigService } from '../src/config/app-config.service';
import { EnvironmentVariables } from '../src/config/env.validation';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { AnomalyDetectionRepository } from '../src/modules/anomaly-detection/anomaly-detection.repository';
import { WorkoutHistoryResponse } from '../src/modules/workout-history/workout-history.types';

const NORMAL_USER_ID = '550e8400-e29b-41d4-a716-446655440001';
const SPIKE_USER_ID = '550e8400-e29b-41d4-a716-446655440023';
const SETS_USER_ID = '550e8400-e29b-41d4-a716-446655440024';
const REPS_USER_ID = '550e8400-e29b-41d4-a716-446655440025';
const FREQUENCY_USER_ID = '550e8400-e29b-41d4-a716-446655440026';
const IDEMPOTENCY_USER_ID = '550e8400-e29b-41d4-a716-446655440027';
const ROLLBACK_USER_ID = '550e8400-e29b-41d4-a716-446655440028';
const USER_A_ID = '550e8400-e29b-41d4-a716-446655440029';
const USER_B_ID = '550e8400-e29b-41d4-a716-446655440030';
const HISTORY_USER_ID = '550e8400-e29b-41d4-a716-446655440031';
const CARRYOVER_USER_ID = '550e8400-e29b-41d4-a716-446655440032';
const UPPERCASE_SPIKE_USER_ID = '550e8400-e29b-41d4-a716-446655440034';
const SOFT_DELETE_BASELINE_USER_ID = '550e8400-e29b-41d4-a716-446655440035';
const TEST_USER_IDS = [
  NORMAL_USER_ID,
  SPIKE_USER_ID,
  SETS_USER_ID,
  REPS_USER_ID,
  FREQUENCY_USER_ID,
  IDEMPOTENCY_USER_ID,
  ROLLBACK_USER_ID,
  USER_A_ID,
  USER_B_ID,
  HISTORY_USER_ID,
  CARRYOVER_USER_ID,
  UPPERCASE_SPIKE_USER_ID,
  SOFT_DELETE_BASELINE_USER_ID,
];

const SQL_INJECTION = "'; DROP TABLE workout_sessions; --";
const FIXED_WORKOUT_DATE = '2026-12-21T08:00:00.000Z';

type AnomalyFlag = {
  anomalyType: string;
  severity: string;
  details: Record<string, string | number | null>;
};

type WorkoutResponse = {
  id: string;
  anomaliesFlagged: AnomalyFlag[];
  exercises: Array<{
    sets: Array<{ setNumber: number; originalUnit: string; weightKg: number }>;
  }>;
};

type ErrorResponse = {
  statusCode: number;
  code: string;
  errorCode: string;
  message: string;
  requestId: string;
  timestamp: string;
  path: string;
};

function applyTestEnv(rateLimitMax: string): void {
  process.env.NODE_ENV = 'test';
  process.env.PORT = '3000';
  process.env.DATABASE_URL =
    process.env.DATABASE_URL ??
    'postgresql://everfit:change_me_local_only@127.0.0.1:5432/everfit_workout?schema=public';
  process.env.LOG_LEVEL = 'silent';
  process.env.CORS_ORIGINS = 'http://localhost:3000';
  process.env.BODY_LIMIT = '1mb';
  process.env.MAX_EXERCISES_PER_SESSION = '50';
  process.env.MAX_SETS_PER_EXERCISE = '50';
  process.env.DEFAULT_PAGE_LIMIT = '20';
  process.env.MAX_PAGE_LIMIT = '100';
  process.env.RATE_LIMIT_TTL_MS = '60000';
  process.env.RATE_LIMIT_MAX = rateLimitMax;
}

async function createTestApp(options?: { rateLimitMax?: number }): Promise<{
  app: INestApplication;
  prismaService: PrismaService;
}> {
  const { AppModule: appModule } = await import('../src/app.module');
  const { configureApp } = await import('../src/main');
  const testingModuleBuilder = Test.createTestingModule({
    imports: [appModule],
  });

  if (options?.rateLimitMax !== undefined) {
    const rateLimitMax = options.rateLimitMax;
    testingModuleBuilder.overrideProvider(AppConfigService).useFactory({
      inject: [ConfigService],
      factory: (
        configService: ConfigService<EnvironmentVariables, true>,
      ): AppConfigService => {
        const appConfigService = new AppConfigService(configService);
        Object.defineProperty(appConfigService, 'rateLimitMax', {
          get: () => rateLimitMax,
        });
        return appConfigService;
      },
    });
  }

  const moduleFixture: TestingModule = await testingModuleBuilder.compile();
  const app = moduleFixture.createNestApplication({ bodyParser: false });
  configureApp(app);
  await app.init();

  return {
    app,
    prismaService: app.get(PrismaService),
  };
}

function assertSanitizedError(
  body: unknown,
  expectedStatus: number,
  expectedCode?: string,
): void {
  const errorBody = body as ErrorResponse & Record<string, unknown>;
  expect(errorBody.statusCode).toBe(expectedStatus);
  expect(typeof errorBody.code).toBe('string');
  expect(errorBody.code.length).toBeGreaterThan(0);
  expect(errorBody.errorCode).toBe(errorBody.code);
  expect(typeof errorBody.requestId).toBe('string');
  expect(typeof errorBody.timestamp).toBe('string');
  expect(typeof errorBody.path).toBe('string');
  if (expectedCode) {
    expect(errorBody.code).toBe(expectedCode);
  }

  const serialized = JSON.stringify(errorBody);
  expect(serialized).not.toMatch(/stack/i);
  expect(serialized).not.toContain('PrismaClient');
  expect(serialized).not.toContain('ThrottlerException');
  expect(serialized).not.toContain('Invalid `prisma');
  expect(errorBody).not.toHaveProperty('stack');
}

describe('Security, rate limiting, and anomaly regression (e2e)', () => {
  let app: INestApplication | undefined;
  let prismaService: PrismaService | undefined;
  let benchPressId: string | undefined;
  let pushUpId: string | undefined;

  beforeAll(async () => {
    applyTestEnv('10000');
    const created = await createTestApp();
    app = created.app;
    prismaService = created.prismaService;
    await cleanupTestRows(created.prismaService);

    benchPressId = (
      await created.prismaService.exercise.findUnique({
        where: { code: 'BARBELL_BENCH_PRESS' },
      })
    )?.id;
    pushUpId = (
      await created.prismaService.exercise.findUnique({
        where: { code: 'PUSH_UP' },
      })
    )?.id;
  });

  afterAll(async () => {
    if (prismaService) {
      await cleanupTestRows(prismaService);
    }
    if (app) {
      await app.close();
    }
  });

  it('returns anomaliesFlagged [] and persists no anomaly rows for a normal workout', async () => {
    const { server, prisma, benchId } = requireFixtures();
    const response = await postWorkout(server, {
      userId: NORMAL_USER_ID,
      exerciseId: benchId,
      sets: [{ reps: 5, weight: 80, unit: 'kg' }],
    });

    expect(response.anomaliesFlagged).toEqual([]);
    const anomalyCount = await prisma.workoutAnomaly.count({
      where: { workoutSessionId: response.id },
    });
    expect(anomalyCount).toBe(0);
  });

  it('flags a non-blocking weight spike and persists an OPEN workout_anomalies row', async () => {
    const { server, prisma, benchId } = requireFixtures();
    await postWorkout(server, {
      userId: SPIKE_USER_ID,
      exerciseId: benchId,
      sets: [{ reps: 5, weight: 100, unit: 'kg' }],
    });

    const spiked = await postWorkout(server, {
      userId: SPIKE_USER_ID,
      exerciseId: benchId,
      sets: [{ reps: 5, weight: 150, unit: 'kg' }],
    });

    expect(spiked.anomaliesFlagged).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          anomalyType: 'WEIGHT_SPIKE',
          severity: 'MEDIUM',
        }),
      ]),
    );
    const persisted = await prisma.workoutAnomaly.findMany({
      where: { workoutSessionId: spiked.id },
    });
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.anomalyType).toBe('WEIGHT_SPIKE');
    expect(persisted[0]?.status).toBe('OPEN');
  });

  it('matches an uppercase exerciseId against the active baseline max query', async () => {
    const { server, benchId } = requireFixtures();
    await postWorkout(server, {
      userId: UPPERCASE_SPIKE_USER_ID,
      exerciseId: benchId,
      sets: [{ reps: 5, weight: 100, unit: 'kg' }],
    });

    const spiked = await postWorkout(server, {
      userId: UPPERCASE_SPIKE_USER_ID,
      exerciseId: benchId.toUpperCase(),
      sets: [{ reps: 5, weight: 150, unit: 'kg' }],
    });

    expect(spiked.anomaliesFlagged).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          anomalyType: 'WEIGHT_SPIKE',
        }),
      ]),
    );
  });

  it('ignores a soft-deleted higher-weight baseline when flagging WEIGHT_SPIKE', async () => {
    const { server, benchId } = requireFixtures();
    await postWorkout(server, {
      userId: SOFT_DELETE_BASELINE_USER_ID,
      exerciseId: benchId,
      sets: [{ reps: 5, weight: 100, unit: 'kg' }],
    });
    const deletedHeavySession = await postWorkout(server, {
      userId: SOFT_DELETE_BASELINE_USER_ID,
      exerciseId: benchId,
      sets: [{ reps: 5, weight: 200, unit: 'kg' }],
    });

    await request(server)
      .delete(`/api/v1/workouts/${deletedHeavySession.id}`)
      .expect(200);

    const spiked = await postWorkout(server, {
      userId: SOFT_DELETE_BASELINE_USER_ID,
      exerciseId: benchId,
      sets: [{ reps: 5, weight: 150, unit: 'kg' }],
    });

    expect(spiked.anomaliesFlagged).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          anomalyType: 'WEIGHT_SPIKE',
          severity: 'MEDIUM',
        }),
      ]),
    );
  });

  it('flags excessive sets and excessive reps without rejecting the workout', async () => {
    const { server, prisma, benchId } = requireFixtures();
    const excessiveSets = await postWorkout(server, {
      userId: SETS_USER_ID,
      exerciseId: benchId,
      sets: Array.from({ length: 20 }, () => ({
        reps: 5,
        weight: 60,
        unit: 'kg',
      })),
    });
    expect(excessiveSets.anomaliesFlagged).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ anomalyType: 'EXCESSIVE_SETS' }),
      ]),
    );

    const excessiveReps = await postWorkout(server, {
      userId: REPS_USER_ID,
      exerciseId: benchId,
      sets: [{ reps: 100, weight: 40, unit: 'kg' }],
    });
    expect(excessiveReps.anomaliesFlagged).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ anomalyType: 'EXCESSIVE_REPS' }),
      ]),
    );

    const persistedCount = await prisma.workoutAnomaly.count({
      where: {
        workoutSessionId: { in: [excessiveSets.id, excessiveReps.id] },
      },
    });
    expect(persistedCount).toBe(2);
  });

  it('flags high-frequency logging on the 10th active session in the window', async () => {
    const { server, benchId } = requireFixtures();
    let lastResponse: WorkoutResponse | undefined;

    for (let sessionIndex = 0; sessionIndex < 10; sessionIndex += 1) {
      lastResponse = await postWorkout(server, {
        userId: FREQUENCY_USER_ID,
        exerciseId: benchId,
        sets: [{ reps: 5, weight: 50, unit: 'kg' }],
      });
    }

    expect(lastResponse?.anomaliesFlagged).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          anomalyType: 'HIGH_FREQUENCY_LOGGING',
        }),
      ]),
    );
  });

  it('replays the original anomaliesFlagged payload without duplicating anomaly rows', async () => {
    const { server, prisma, benchId } = requireFixtures();
    const payload = {
      userId: IDEMPOTENCY_USER_ID,
      workoutDate: FIXED_WORKOUT_DATE,
      exercises: [
        {
          exerciseId: benchId,
          sets: [{ reps: 100, weight: 40, unit: 'kg' }],
        },
      ],
    };

    const first = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'anomaly-replay-1')
      .send(payload)
      .expect(201);
    const firstBody = first.body as WorkoutResponse;
    expect(firstBody.anomaliesFlagged.length).toBeGreaterThan(0);

    const replay = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'anomaly-replay-1')
      .send(payload)
      .expect(201);
    expect(replay.headers['x-idempotency-replay']).toBe('true');
    expect((replay.body as WorkoutResponse).anomaliesFlagged).toEqual(
      firstBody.anomaliesFlagged,
    );

    const anomalyCount = await prisma.workoutAnomaly.count({
      where: { workoutSessionId: firstBody.id },
    });
    expect(anomalyCount).toBe(firstBody.anomaliesFlagged.length);
  });

  it('rolls back the session, PRs, anomalies, and idempotency key when anomaly persistence fails', async () => {
    const { server, prisma, benchId } = requireFixtures();
    if (!app) {
      throw new Error('E2E application was not initialized');
    }
    const anomalyDetectionRepository = app.get(AnomalyDetectionRepository);
    const insertAnomaliesSpy = jest
      .spyOn(anomalyDetectionRepository, 'insertAnomalies')
      .mockRejectedValue(new Error('forced anomaly persistence failure'));

    try {
      const response = await request(server)
        .post('/api/v1/workouts')
        .set('Idempotency-Key', 'anomaly-rollback-1')
        .send({
          userId: ROLLBACK_USER_ID,
          workoutDate: FIXED_WORKOUT_DATE,
          exercises: [
            {
              exerciseId: benchId,
              sets: [{ reps: 100, weight: 40, unit: 'kg' }],
            },
          ],
        })
        .expect(500);

      assertSanitizedError(response.body, 500, 'INTERNAL_SERVER_ERROR');
      expect(JSON.stringify(response.body)).not.toContain(
        'forced anomaly persistence failure',
      );

      const sessionCount = await prisma.workoutSession.count({
        where: { userId: ROLLBACK_USER_ID },
      });
      const personalRecordCount = await prisma.personalRecord.count({
        where: { userId: ROLLBACK_USER_ID },
      });
      const idempotencyCount = await prisma.idempotencyKey.count({
        where: { userId: ROLLBACK_USER_ID },
      });
      expect(sessionCount).toBe(0);
      expect(personalRecordCount).toBe(0);
      expect(idempotencyCount).toBe(0);
    } finally {
      insertAnomaliesSpy.mockRestore();
    }
  });

  it('rejects SQL injection and ILIKE wildcard payloads without leaking internals', async () => {
    const { server } = requireFixtures();

    const catalogInjection = await request(server)
      .get('/api/v1/exercises')
      .query({ search: SQL_INJECTION, muscleGroup: SQL_INJECTION })
      .expect(200);
    expect(JSON.stringify(catalogInjection.body)).not.toContain('PrismaClient');

    const wildcardSearch = await request(server)
      .get('/api/v1/exercises')
      .query({ search: '%' })
      .expect(200);
    expect(
      Array.isArray((wildcardSearch.body as { data: unknown[] }).data),
    ).toBe(true);

    const historyInjection = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({
        exerciseName: SQL_INJECTION,
        muscleGroup: SQL_INJECTION,
        cursor: SQL_INJECTION,
        unit: SQL_INJECTION,
      });
    expect(historyInjection.status).toBeGreaterThanOrEqual(400);
    expect(historyInjection.status).toBeLessThan(500);
    assertSanitizedError(historyInjection.body, historyInjection.status);

    const invalidUser = await request(server)
      .get(`/api/v1/users/${encodeURIComponent(SQL_INJECTION)}/workouts`)
      .expect(400);
    assertSanitizedError(invalidUser.body, 400);

    const invalidExercise = await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: HISTORY_USER_ID,
        workoutDate: FIXED_WORKOUT_DATE,
        exercises: [
          {
            exerciseId: SQL_INJECTION,
            exerciseCode: SQL_INJECTION,
            sets: [{ reps: 5, weight: 80, unit: SQL_INJECTION }],
          },
        ],
      })
      .expect(400);
    assertSanitizedError(invalidExercise.body, 400);

    const percentHistory = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ exerciseName: '%' })
      .expect(200);
    expect((percentHistory.body as WorkoutHistoryResponse).data).toEqual([]);

    const underscoreHistory = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ exerciseName: '_' })
      .expect(200);
    expect((underscoreHistory.body as WorkoutHistoryResponse).data).toEqual([]);

    const backslashHistory = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ exerciseName: '\\' })
      .expect(200);
    expect((backslashHistory.body as WorkoutHistoryResponse).data).toEqual([]);
  });

  it('rejects oversized strings, malformed idempotency keys, unknown properties, and oversized bodies', async () => {
    const { server, benchId } = requireFixtures();

    const oversizedName = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ exerciseName: 'a'.repeat(151) })
      .expect(400);
    assertSanitizedError(oversizedName.body, 400);

    const oversizedMuscle = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ muscleGroup: 'a'.repeat(51) })
      .expect(400);
    assertSanitizedError(oversizedMuscle.body, 400);

    const oversizedCursor = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ cursor: 'a'.repeat(257) })
      .expect(400);
    assertSanitizedError(oversizedCursor.body, 400);

    const spacedKey = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'bad key')
      .send({
        userId: CARRYOVER_USER_ID,
        workoutDate: FIXED_WORKOUT_DATE,
        exercises: [
          {
            exerciseId: benchId,
            sets: [{ reps: 5, weight: 80, unit: 'kg' }],
          },
        ],
      })
      .expect(400);
    assertSanitizedError(spacedKey.body, 400);

    const longKey = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'a'.repeat(129))
      .send({
        userId: CARRYOVER_USER_ID,
        workoutDate: FIXED_WORKOUT_DATE,
        exercises: [
          {
            exerciseId: benchId,
            sets: [{ reps: 5, weight: 80, unit: 'kg' }],
          },
        ],
      })
      .expect(400);
    assertSanitizedError(longKey.body, 400);

    const unknownProperty = await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: CARRYOVER_USER_ID,
        workoutDate: FIXED_WORKOUT_DATE,
        extraField: true,
        exercises: [
          {
            exerciseId: benchId,
            sets: [{ reps: 5, weight: 80, unit: 'kg' }],
          },
        ],
      })
      .expect(400);
    assertSanitizedError(unknownProperty.body, 400);

    const protoResponse = await request(server)
      .post('/api/v1/workouts')
      .set('Content-Type', 'application/json')
      .send(
        `{"userId":"${CARRYOVER_USER_ID}","workoutDate":"${FIXED_WORKOUT_DATE}","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"exercises":[{"exerciseId":"${benchId}","sets":[{"reps":5,"weight":80,"unit":"kg"}]}]}`,
      );
    expect([400, 201]).toContain(protoResponse.status);
    if (protoResponse.status === 400) {
      assertSanitizedError(protoResponse.body, 400);
    } else {
      expect(JSON.stringify(protoResponse.body)).not.toContain('PrismaClient');
    }
    expect(
      (Object.prototype as { polluted?: boolean }).polluted,
    ).toBeUndefined();

    const oversizedBody = await request(server)
      .post('/api/v1/workouts')
      .set('Content-Type', 'application/json')
      .send(
        JSON.stringify({
          userId: CARRYOVER_USER_ID,
          workoutDate: FIXED_WORKOUT_DATE,
          padding: 'x'.repeat(1_200_000),
          exercises: [
            {
              exerciseId: benchId,
              sets: [{ reps: 5, weight: 80, unit: 'kg' }],
            },
          ],
        }),
      )
      .expect(413);
    assertSanitizedError(oversizedBody.body, 413, 'PAYLOAD_TOO_LARGE');
  });

  it('validates workout-history bounds, lb-origin conversion, and multi-set order', async () => {
    const { server, benchId } = requireFixtures();
    await postWorkout(server, {
      userId: HISTORY_USER_ID,
      exerciseId: benchId,
      sets: [
        { reps: 10, weight: 135, unit: 'lb' },
        { reps: 8, weight: 155, unit: 'lb' },
      ],
    });

    const invertedRange = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ fromDate: '2026-12-22', toDate: '2026-12-21' })
      .expect(400);
    assertSanitizedError(invertedRange.body, 400, 'INVALID_DATE_RANGE');

    const invalidCalendarDate = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ fromDate: '2026-02-31' })
      .expect(400);
    assertSanitizedError(invalidCalendarDate.body, 400);

    for (const invalidLimit of ['0', '10.5', '101']) {
      const invalidLimitResponse = await request(server)
        .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
        .query({ limit: invalidLimit })
        .expect(400);
      assertSanitizedError(invalidLimitResponse.body, 400);
    }

    const kilogramHistory = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ unit: 'kg' })
      .expect(200);
    const kilogramBody = kilogramHistory.body as WorkoutHistoryResponse;
    expect(
      kilogramBody.data[0]?.exercises[0]?.sets.map((set) => set.setNumber),
    ).toEqual([1, 2]);
    expect(kilogramBody.data[0]?.exercises[0]?.sets[0]?.originalUnit).toBe(
      'lb',
    );
    expect(kilogramBody.data[0]?.exercises[0]?.sets[0]?.weight).toBe(61.24);

    const poundHistory = await request(server)
      .get(`/api/v1/users/${HISTORY_USER_ID}/workouts`)
      .query({ unit: 'lb' })
      .expect(200);
    const poundBody = poundHistory.body as WorkoutHistoryResponse;
    expect(poundBody.data[0]?.exercises[0]?.sets[0]?.weight).toBe(135);
    expect(poundBody.data[0]?.exercises[0]?.sets[1]?.weight).toBe(155);
  });

  it('returns Helmet headers and sanitized 404/400/422/500 envelopes', async () => {
    const { server, prisma, benchId, pushId } = requireFixtures();

    const health = await request(server).get('/health').expect(200);
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBeDefined();

    const missing = await request(server)
      .get('/api/v1/does-not-exist')
      .expect(404);
    assertSanitizedError(missing.body, 404);

    const invalidWeight = await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: CARRYOVER_USER_ID,
        workoutDate: FIXED_WORKOUT_DATE,
        exercises: [
          {
            exerciseId: benchId,
            sets: [{ reps: 5, weight: 0, unit: 'kg' }],
          },
        ],
      })
      .expect(422);
    assertSanitizedError(invalidWeight.body, 422, 'INVALID_EXERCISE_WEIGHT');

    const bodyweightWeight = await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: CARRYOVER_USER_ID,
        workoutDate: FIXED_WORKOUT_DATE,
        exercises: [
          {
            exerciseId: pushId,
            sets: [{ reps: 10, weight: 5, unit: 'kg' }],
          },
        ],
      })
      .expect(422);
    assertSanitizedError(bodyweightWeight.body, 422, 'INVALID_EXERCISE_WEIGHT');

    const transactionSpy = jest
      .spyOn(prisma, '$transaction')
      .mockRejectedValue(new Error('forced internal failure'));
    try {
      const internalError = await request(server)
        .post('/api/v1/workouts')
        .send({
          userId: CARRYOVER_USER_ID,
          workoutDate: FIXED_WORKOUT_DATE,
          exercises: [
            {
              exerciseId: benchId,
              sets: [{ reps: 5, weight: 80, unit: 'kg' }],
            },
          ],
        })
        .expect(500);
      assertSanitizedError(internalError.body, 500, 'INTERNAL_SERVER_ERROR');
      expect(JSON.stringify(internalError.body)).not.toContain(
        'forced internal failure',
      );
    } finally {
      transactionSpy.mockRestore();
    }
  });

  it('prevents user A from reading user B sessions, PR snapshots, PR history, or period-best comparisons', async () => {
    const { server, benchId } = requireFixtures();
    const userBSession = await postWorkout(server, {
      userId: USER_B_ID,
      exerciseId: benchId,
      sets: [{ reps: 5, weight: 120, unit: 'kg' }],
    });

    const historyA = await request(server)
      .get(`/api/v1/users/${USER_A_ID}/workouts`)
      .expect(200);
    const historyBody = historyA.body as WorkoutHistoryResponse;
    expect(historyBody.data.map((session) => session.id)).not.toContain(
      userBSession.id,
    );

    const snapshotA = await request(server)
      .get(`/api/v1/users/${USER_A_ID}/personal-records`)
      .expect(200);
    expect((snapshotA.body as { records: unknown }).records).toBeNull();

    const prHistoryA = await request(server)
      .get(`/api/v1/users/${USER_A_ID}/personal-records/history`)
      .query({ exerciseId: benchId })
      .expect(200);
    expect((prHistoryA.body as { data: unknown[] }).data).toEqual([]);

    const compareA = await request(server)
      .get(`/api/v1/users/${USER_A_ID}/personal-records/compare`)
      .query({
        exerciseId: benchId,
        currentFrom: '2026-12-01',
        currentTo: '2026-12-31',
        previousFrom: '2026-11-01',
        previousTo: '2026-11-30',
      })
      .expect(200);
    const compareBody = compareA.body as {
      comparison?: Record<string, { current: unknown; previous: unknown }>;
    };
    const metricValues = Object.values(compareBody.comparison ?? {});
    for (const metric of metricValues) {
      expect(metric.current).toBeNull();
      expect(metric.previous).toBeNull();
    }
  });

  it('returns 409 when an Idempotency-Key is reused with a different payload', async () => {
    const { server, benchId } = requireFixtures();
    await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'carryover-mismatch-1')
      .send({
        userId: CARRYOVER_USER_ID,
        workoutDate: FIXED_WORKOUT_DATE,
        exercises: [
          {
            exerciseId: benchId,
            sets: [{ reps: 5, weight: 80, unit: 'kg' }],
          },
        ],
      })
      .expect(201);

    const mismatch = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'carryover-mismatch-1')
      .send({
        userId: CARRYOVER_USER_ID,
        workoutDate: FIXED_WORKOUT_DATE,
        exercises: [
          {
            exerciseId: benchId,
            sets: [{ reps: 6, weight: 80, unit: 'kg' }],
          },
        ],
      })
      .expect(409);
    assertSanitizedError(
      mismatch.body,
      409,
      'IDEMPOTENCY_KEY_PAYLOAD_MISMATCH',
    );
  });

  function requireFixtures(): {
    server: App;
    prisma: PrismaService;
    benchId: string;
    pushId: string;
  } {
    if (!app || !prismaService || !benchPressId || !pushUpId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    return {
      server: app.getHttpServer() as App,
      prisma: prismaService,
      benchId: benchPressId,
      pushId: pushUpId,
    };
  }
});

describe('Rate limiting (e2e)', () => {
  let app: INestApplication | undefined;

  beforeAll(async () => {
    applyTestEnv('3');
    const created = await createTestApp({ rateLimitMax: 3 });
    app = created.app;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('returns 429 RATE_LIMIT_EXCEEDED after the configured limit and keeps health probes exempt', async () => {
    if (!app) {
      throw new Error('E2E application was not initialized');
    }

    const server = app.getHttpServer() as App;
    await request(server).get('/api/v1/exercises').expect(200);
    await request(server).get('/api/v1/exercises').expect(200);
    await request(server).get('/api/v1/exercises').expect(200);

    const limited = await request(server).get('/api/v1/exercises').expect(429);
    assertSanitizedError(limited.body, 429, 'RATE_LIMIT_EXCEEDED');
    expect((limited.body as ErrorResponse).message).toBe('Too Many Requests');

    await request(server).get('/health').expect(200);
    await request(server).get('/api/v1/health').expect(200);
  });
});

async function postWorkout(
  server: App,
  input: {
    userId: string;
    exerciseId: string;
    sets: Array<{ reps: number; weight: number; unit: string }>;
  },
): Promise<WorkoutResponse> {
  const response = await request(server)
    .post('/api/v1/workouts')
    .send({
      userId: input.userId,
      workoutDate: FIXED_WORKOUT_DATE,
      exercises: [
        {
          exerciseId: input.exerciseId,
          sets: input.sets,
        },
      ],
    })
    .expect(201);

  return response.body as WorkoutResponse;
}

async function cleanupTestRows(prismaService: PrismaService): Promise<void> {
  await prismaService.idempotencyKey.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prismaService.personalRecordHistory.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prismaService.personalRecord.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });

  const sessions = await prismaService.workoutSession.findMany({
    where: { userId: { in: TEST_USER_IDS } },
    select: { id: true },
  });
  const sessionIds = sessions.map((session) => session.id);
  if (sessionIds.length === 0) {
    return;
  }

  await prismaService.workoutAnomaly.deleteMany({
    where: { workoutSessionId: { in: sessionIds } },
  });
  await prismaService.workoutSet.deleteMany({
    where: { workoutSessionId: { in: sessionIds } },
  });
  await prismaService.workoutExercise.deleteMany({
    where: { workoutSessionId: { in: sessionIds } },
  });
  await prismaService.workoutSession.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
}
