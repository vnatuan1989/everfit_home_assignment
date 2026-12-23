import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { PersonalRecordsService } from '../src/modules/personal-records/personal-records.service';

const WEIGHTED_USER_ID = '550e8400-e29b-41d4-a716-446655440022';
const UPGRADE_USER_ID = '550e8400-e29b-41d4-a716-446655440015';
const BODYWEIGHT_USER_ID = '550e8400-e29b-41d4-a716-446655440021';
const TIE_USER_ID = '550e8400-e29b-41d4-a716-446655440020';
const IDEMPOTENCY_USER_ID = '550e8400-e29b-41d4-a716-446655440019';
const ROLLBACK_USER_ID = '550e8400-e29b-41d4-a716-446655440018';
const CONCURRENT_WEIGHT_USER_ID = '550e8400-e29b-41d4-a716-446655440017';
const CONCURRENT_ORDER_USER_ID = '550e8400-e29b-41d4-a716-446655440016';
const TEST_USER_IDS = [
  WEIGHTED_USER_ID,
  UPGRADE_USER_ID,
  BODYWEIGHT_USER_ID,
  TIE_USER_ID,
  IDEMPOTENCY_USER_ID,
  ROLLBACK_USER_ID,
  CONCURRENT_WEIGHT_USER_ID,
  CONCURRENT_ORDER_USER_ID,
];

type NewPersonalRecord = {
  exerciseId: string;
  metricType: string;
  value: number;
  unit: string;
  achievedAt: string;
};

type WorkoutResponse = {
  id: string;
  newPersonalRecords: NewPersonalRecord[];
};

function applyTestEnv(): void {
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
  process.env.RATE_LIMIT_MAX = '100';
}

describe('PR engine POST /api/v1/workouts (e2e)', () => {
  let app: INestApplication | undefined;
  let prismaService: PrismaService | undefined;
  let personalRecordsService: PersonalRecordsService | undefined;
  let benchPressId: string | undefined;
  let backSquatId: string | undefined;
  let pushUpId: string | undefined;

  beforeAll(async () => {
    applyTestEnv();

    const { AppModule: appModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/main');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [appModule],
    }).compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();

    const initializedPrisma = app.get(PrismaService);
    prismaService = initializedPrisma;
    personalRecordsService = app.get(PersonalRecordsService);
    benchPressId = (
      await initializedPrisma.exercise.findUnique({
        where: { code: 'BARBELL_BENCH_PRESS' },
      })
    )?.id;
    backSquatId = (
      await initializedPrisma.exercise.findUnique({
        where: { code: 'BACK_SQUAT' },
      })
    )?.id;
    pushUpId = (
      await initializedPrisma.exercise.findUnique({
        where: { code: 'PUSH_UP' },
      })
    )?.id;

    await cleanupTestRows(initializedPrisma);
  });

  afterAll(async () => {
    if (prismaService) {
      await cleanupTestRows(prismaService);
    }

    if (app) {
      await app.close();
    }
  });

  it('creates weighted and bodyweight PR snapshots, history, and response records', async () => {
    if (!benchPressId || !pushUpId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const weighted = await postWorkout(WEIGHTED_USER_ID, {
      workoutDate: '2026-12-21T01:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });
    expect(
      weighted.newPersonalRecords.map((record) => record.metricType).sort(),
    ).toEqual(['ESTIMATED_1RM', 'MAX_SET_VOLUME', 'MAX_WEIGHT']);

    const weightedSnapshots = await prismaService.personalRecord.findMany({
      where: { userId: WEIGHTED_USER_ID, exerciseId: benchPressId },
    });
    const weightedHistory = await prismaService.personalRecordHistory.findMany({
      where: { userId: WEIGHTED_USER_ID, exerciseId: benchPressId },
    });
    expect(weightedSnapshots).toHaveLength(3);
    expect(weightedHistory).toHaveLength(3);
    expect(
      weightedSnapshots
        .find((row) => row.metricType === 'MAX_WEIGHT')
        ?.bestValue.toFixed(4),
    ).toBe('100.0000');

    const bodyweight = await postWorkout(BODYWEIGHT_USER_ID, {
      workoutDate: '2026-12-21T02:00:00.000Z',
      exercises: [
        {
          exerciseId: pushUpId,
          sets: [
            { reps: 25, weight: 0, unit: 'kg' },
            { reps: 20, weight: 0, unit: 'kg' },
          ],
        },
      ],
    });
    expect(
      bodyweight.newPersonalRecords.map((record) => record.metricType).sort(),
    ).toEqual(['MAX_REPS', 'MAX_SESSION_REPS']);

    const bodyweightSnapshots = await prismaService.personalRecord.findMany({
      where: { userId: BODYWEIGHT_USER_ID, exerciseId: pushUpId },
    });
    expect(
      bodyweightSnapshots
        .find((row) => row.metricType === 'MAX_REPS')
        ?.bestValue.toFixed(4),
    ).toBe('25.0000');
    expect(
      bodyweightSnapshots
        .find((row) => row.metricType === 'MAX_SESSION_REPS')
        ?.bestValue.toFixed(4),
    ).toBe('45.0000');
    expect(
      bodyweightSnapshots.find((row) => row.metricType === 'MAX_SESSION_REPS')
        ?.sourceSetId,
    ).toBeNull();
  });

  it('leaves snapshots unchanged for worse or equal later sessions and upgrades on a better session', async () => {
    if (!benchPressId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    await postWorkout(UPGRADE_USER_ID, {
      workoutDate: '2026-12-21T01:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const worse = await postWorkout(UPGRADE_USER_ID, {
      workoutDate: '2026-12-22T01:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 90, unit: 'kg' }],
        },
      ],
    });
    expect(worse.newPersonalRecords).toEqual([]);

    const equal = await postWorkout(UPGRADE_USER_ID, {
      workoutDate: '2026-12-23T01:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });
    expect(equal.newPersonalRecords).toEqual([]);

    const historyAfterEqual = await prismaService.personalRecordHistory.count({
      where: { userId: UPGRADE_USER_ID, metricType: 'MAX_WEIGHT' },
    });
    expect(historyAfterEqual).toBe(1);

    const better = await postWorkout(UPGRADE_USER_ID, {
      workoutDate: '2026-12-24T01:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 110, unit: 'kg' }],
        },
      ],
    });
    expect(
      better.newPersonalRecords.some(
        (record) => record.metricType === 'MAX_WEIGHT' && record.value === 110,
      ),
    ).toBe(true);

    const upgraded = await prismaService.personalRecord.findUnique({
      where: {
        userId_exerciseId_metricType: {
          userId: UPGRADE_USER_ID,
          exerciseId: benchPressId,
          metricType: 'MAX_WEIGHT',
        },
      },
    });
    expect(upgraded?.bestValue.toFixed(4)).toBe('110.0000');
    expect(upgraded?.sourceSessionId).toBe(better.id);

    const historyAfterUpgrade = await prismaService.personalRecordHistory.count(
      {
        where: { userId: UPGRADE_USER_ID, metricType: 'MAX_WEIGHT' },
      },
    );
    expect(historyAfterUpgrade).toBe(2);
  });

  it('treats 220.4623 lb as 100 kg and keeps the earlier equal PR', async () => {
    if (!benchPressId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const first = await postWorkout(TIE_USER_ID, {
      workoutDate: '2026-12-20T01:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const equivalentLb = await postWorkout(TIE_USER_ID, {
      workoutDate: '2026-12-21T01:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 220.4623, unit: 'lb' }],
        },
      ],
    });
    expect(
      equivalentLb.newPersonalRecords.filter(
        (record) => record.metricType === 'MAX_WEIGHT',
      ),
    ).toEqual([]);

    const lbSet = await prismaService.workoutSet.findFirst({
      where: { workoutSessionId: equivalentLb.id },
    });
    expect(lbSet?.weightKg.toFixed(4)).toBe('100.0000');

    const snapshot = await prismaService.personalRecord.findUnique({
      where: {
        userId_exerciseId_metricType: {
          userId: TIE_USER_ID,
          exerciseId: benchPressId,
          metricType: 'MAX_WEIGHT',
        },
      },
    });
    expect(snapshot?.sourceSessionId).toBe(first.id);
    expect(snapshot?.bestValue.toFixed(4)).toBe('100.0000');
  });

  it('replays idempotent PR responses without duplicating history rows', async () => {
    if (!app || !benchPressId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const payload = {
      userId: IDEMPOTENCY_USER_ID,
      workoutDate: '2026-12-21T03:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 105, unit: 'kg' }],
        },
      ],
    };
    const server = app.getHttpServer() as App;
    const first = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'pr-engine-replay-1')
      .send(payload)
      .expect(201);
    const replay = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'pr-engine-replay-1')
      .send(payload)
      .expect(201);

    expect(replay.headers['x-idempotency-replay']).toBe('true');
    expect(replay.body).toEqual(first.body);
    expect(
      (first.body as WorkoutResponse).newPersonalRecords.length,
    ).toBeGreaterThan(0);

    const historyCount = await prismaService.personalRecordHistory.count({
      where: { userId: IDEMPOTENCY_USER_ID },
    });
    const sessionCount = await prismaService.workoutSession.count({
      where: { userId: IDEMPOTENCY_USER_ID },
    });
    expect(historyCount).toBe(3);
    expect(sessionCount).toBe(1);
  });

  it('rolls back workout and PR rows when PR persistence fails', async () => {
    if (!app || !benchPressId || !prismaService || !personalRecordsService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const persistSpy = jest
      .spyOn(personalRecordsService, 'evaluateAndPersistSessionPrs')
      .mockRejectedValue(new Error('forced PR persistence failure'));

    try {
      const server = app.getHttpServer() as App;
      await request(server)
        .post('/api/v1/workouts')
        .set('Idempotency-Key', 'pr-engine-rollback-1')
        .send({
          userId: ROLLBACK_USER_ID,
          workoutDate: '2026-12-21T04:00:00.000Z',
          exercises: [
            {
              exerciseId: benchPressId,
              sets: [{ reps: 5, weight: 100, unit: 'kg' }],
            },
          ],
        })
        .expect(500);

      expect(
        await prismaService.workoutSession.count({
          where: { userId: ROLLBACK_USER_ID },
        }),
      ).toBe(0);
      expect(
        await prismaService.personalRecord.count({
          where: { userId: ROLLBACK_USER_ID },
        }),
      ).toBe(0);
      expect(
        await prismaService.personalRecordHistory.count({
          where: { userId: ROLLBACK_USER_ID },
        }),
      ).toBe(0);
      expect(
        await prismaService.idempotencyKey.count({
          where: { userId: ROLLBACK_USER_ID },
        }),
      ).toBe(0);
    } finally {
      persistSpy.mockRestore();
    }
  });

  it('keeps the highest concurrent PR and avoids deadlocks on reversed exercise order', async () => {
    if (!app || !benchPressId || !backSquatId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    const [lower, higher] = await Promise.all([
      request(server)
        .post('/api/v1/workouts')
        .send({
          userId: CONCURRENT_WEIGHT_USER_ID,
          workoutDate: '2026-12-21T05:00:00.000Z',
          exercises: [
            {
              exerciseId: benchPressId,
              sets: [{ reps: 5, weight: 80, unit: 'kg' }],
            },
          ],
        }),
      request(server)
        .post('/api/v1/workouts')
        .send({
          userId: CONCURRENT_WEIGHT_USER_ID,
          workoutDate: '2026-12-21T05:01:00.000Z',
          exercises: [
            {
              exerciseId: benchPressId,
              sets: [{ reps: 5, weight: 120, unit: 'kg' }],
            },
          ],
        }),
    ]);

    expect(lower.status).toBe(201);
    expect(higher.status).toBe(201);

    const weightSnapshot = await prismaService.personalRecord.findUnique({
      where: {
        userId_exerciseId_metricType: {
          userId: CONCURRENT_WEIGHT_USER_ID,
          exerciseId: benchPressId,
          metricType: 'MAX_WEIGHT',
        },
      },
    });
    expect(weightSnapshot?.bestValue.toFixed(4)).toBe('120.0000');

    const [benchThenSquat, squatThenBench] = await Promise.all([
      request(server)
        .post('/api/v1/workouts')
        .send({
          userId: CONCURRENT_ORDER_USER_ID,
          workoutDate: '2026-12-21T06:00:00.000Z',
          exercises: [
            {
              exerciseId: benchPressId,
              sets: [{ reps: 5, weight: 90, unit: 'kg' }],
            },
            {
              exerciseId: backSquatId,
              sets: [{ reps: 5, weight: 140, unit: 'kg' }],
            },
          ],
        }),
      request(server)
        .post('/api/v1/workouts')
        .send({
          userId: CONCURRENT_ORDER_USER_ID,
          workoutDate: '2026-12-21T06:01:00.000Z',
          exercises: [
            {
              exerciseId: backSquatId,
              sets: [{ reps: 5, weight: 150, unit: 'kg' }],
            },
            {
              exerciseId: benchPressId,
              sets: [{ reps: 5, weight: 95, unit: 'kg' }],
            },
          ],
        }),
    ]);

    expect(benchThenSquat.status).toBe(201);
    expect(squatThenBench.status).toBe(201);

    const benchSnapshot = await prismaService.personalRecord.findUnique({
      where: {
        userId_exerciseId_metricType: {
          userId: CONCURRENT_ORDER_USER_ID,
          exerciseId: benchPressId,
          metricType: 'MAX_WEIGHT',
        },
      },
    });
    const squatSnapshot = await prismaService.personalRecord.findUnique({
      where: {
        userId_exerciseId_metricType: {
          userId: CONCURRENT_ORDER_USER_ID,
          exerciseId: backSquatId,
          metricType: 'MAX_WEIGHT',
        },
      },
    });
    expect(benchSnapshot?.bestValue.toFixed(4)).toBe('95.0000');
    expect(squatSnapshot?.bestValue.toFixed(4)).toBe('150.0000');
  });

  async function postWorkout(
    userId: string,
    payload: {
      workoutDate: string;
      exercises: Array<{
        exerciseId: string;
        sets: Array<{ reps: number; weight: number; unit: string }>;
      }>;
    },
  ): Promise<WorkoutResponse> {
    if (!app) {
      throw new Error('E2E application was not initialized');
    }

    const server = app.getHttpServer() as App;
    const response = await request(server)
      .post('/api/v1/workouts')
      .send({ userId, ...payload })
      .expect(201);

    return response.body as WorkoutResponse;
  }
});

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
