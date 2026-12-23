import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';

const TEST_USER_ID = '550e8400-e29b-41d4-a716-446655440099';
const UNKNOWN_EXERCISE_ID = '00000000-0000-4000-8000-000000000099';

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

describe('POST /api/v1/workouts (e2e)', () => {
  let app: INestApplication | undefined;
  let prismaService: PrismaService | undefined;
  let benchPressId: string | undefined;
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
    const benchPress = await initializedPrisma.exercise.findUnique({
      where: { code: 'BARBELL_BENCH_PRESS' },
    });
    const pushUp = await initializedPrisma.exercise.findUnique({
      where: { code: 'PUSH_UP' },
    });
    benchPressId = benchPress?.id;
    pushUpId = pushUp?.id;
  });

  afterAll(async () => {
    if (prismaService) {
      await cleanupTestRows(prismaService);
    }

    if (app) {
      await app.close();
    }
  });

  it('creates a session with kg and lb sets persisted accurately', async () => {
    if (!app || !prismaService || !benchPressId || !pushUpId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    const response = await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: TEST_USER_ID,
        workoutDate: '2026-12-21T08:00:00+07:00',
        sourceType: 'MANUAL',
        exercises: [
          {
            exerciseId: benchPressId,
            sets: [
              { reps: 10, weight: 135, unit: 'lb' },
              { reps: 8, weight: 100, unit: 'kg' },
            ],
          },
          {
            exerciseId: pushUpId,
            sets: [{ reps: 25, weight: 0, unit: 'kg' }],
          },
        ],
      })
      .expect(201);

    const body = response.body as {
      id: string;
      userId: string;
      workoutDate: string;
      exercises: Array<{
        exerciseId: string;
        position: number;
        sets: Array<{
          originalWeight: number;
          originalUnit: string;
          weightKg: number;
        }>;
      }>;
      newPersonalRecords: unknown[];
      anomaliesFlagged: unknown[];
    };

    expect(body.userId).toBe(TEST_USER_ID);
    expect(body.workoutDate).toBe('2026-12-21T01:00:00.000Z');
    expect(body.exercises).toHaveLength(2);
    expect(body.newPersonalRecords.length).toBeGreaterThan(0);
    expect(body.anomaliesFlagged).toEqual([]);

    const persistedSets = await prismaService.workoutSet.findMany({
      where: { workoutSessionId: body.id },
      orderBy: { setNumber: 'asc' },
    });
    const lbSet = persistedSets.find((set) => set.originalUnit === 'lb');
    const kgSet = persistedSets.find(
      (set) =>
        set.originalUnit === 'kg' &&
        set.originalWeight.toFixed(4) === '100.0000',
    );

    expect(lbSet?.originalWeight.toFixed(4)).toBe('135.0000');
    expect(lbSet?.weightKg.toFixed(4)).toBe('61.2350');
    expect(kgSet?.weightKg.toFixed(4)).toBe('100.0000');
  });

  it('allows the same exerciseId at different positions', async () => {
    if (!app || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    const response = await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: TEST_USER_ID,
        workoutDate: '2026-12-21T09:00:00.000Z',
        exercises: [
          {
            exerciseId: benchPressId,
            position: 1,
            sets: [{ reps: 8, weight: 90, unit: 'kg' }],
          },
          {
            exerciseId: benchPressId,
            position: 2,
            sets: [{ reps: 6, weight: 95, unit: 'kg' }],
          },
        ],
      })
      .expect(201);

    const body = response.body as {
      exercises: Array<{ exerciseId: string; position: number }>;
    };
    expect(body.exercises.map((exercise) => exercise.exerciseId)).toEqual([
      benchPressId,
      benchPressId,
    ]);
    expect(body.exercises.map((exercise) => exercise.position)).toEqual([1, 2]);
  });

  it('rejects unknown exercise ids without writing a session', async () => {
    if (!app || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const beforeCount = await prismaService.workoutSession.count({
      where: { userId: TEST_USER_ID },
    });

    const server = app.getHttpServer() as App;
    await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: TEST_USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseId: UNKNOWN_EXERCISE_ID,
            sets: [{ reps: 8, weight: 80, unit: 'kg' }],
          },
        ],
      })
      .expect(422);

    const afterCount = await prismaService.workoutSession.count({
      where: { userId: TEST_USER_ID },
    });
    expect(afterCount).toBe(beforeCount);
  });

  it('rejects extra unknown JSON properties with 400', async () => {
    if (!app || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: TEST_USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        unexpectedField: true,
        exercises: [
          {
            exerciseId: benchPressId,
            sets: [{ reps: 8, weight: 80, unit: 'kg' }],
          },
        ],
      })
      .expect(400);
  });

  it('rolls back the transaction so no orphan session rows remain', async () => {
    if (!app || !prismaService || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const beforeSessions = await prismaService.workoutSession.count({
      where: { userId: TEST_USER_ID },
    });
    const beforeExercises = await prismaService.workoutExercise.count({
      where: { workoutSession: { userId: TEST_USER_ID } },
    });

    const originalTransaction = prismaService.$transaction.bind(prismaService);
    const transactionSpy = jest
      .spyOn(prismaService, '$transaction')
      .mockImplementation((callback: unknown) => {
        if (typeof callback !== 'function') {
          throw new Error('Expected interactive Prisma transaction callback');
        }

        return originalTransaction(async (tx) => {
          await (callback as (tx: unknown) => Promise<unknown>)(tx);
          throw new Error('forced workout write failure');
        });
      });

    const server = app.getHttpServer() as App;
    try {
      await request(server)
        .post('/api/v1/workouts')
        .send({
          userId: TEST_USER_ID,
          workoutDate: '2026-12-21T10:00:00.000Z',
          exercises: [
            {
              exerciseId: benchPressId,
              sets: [{ reps: 5, weight: 70, unit: 'kg' }],
            },
          ],
        })
        .expect(500);
    } finally {
      transactionSpy.mockRestore();
    }

    const afterSessions = await prismaService.workoutSession.count({
      where: { userId: TEST_USER_ID },
    });
    const afterExercises = await prismaService.workoutExercise.count({
      where: { workoutSession: { userId: TEST_USER_ID } },
    });

    expect(afterSessions).toBe(beforeSessions);
    expect(afterExercises).toBe(beforeExercises);
  });

  it('accepts an uppercase UUID exerciseId', async () => {
    if (!app || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    const response = await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: TEST_USER_ID,
        workoutDate: '2026-12-21T11:00:00.000Z',
        exercises: [
          {
            exerciseId: benchPressId.toUpperCase(),
            sets: [{ reps: 5, weight: 60, unit: 'kg' }],
          },
        ],
      })
      .expect(201);

    const body = response.body as { exercises: Array<{ exerciseId: string }> };
    expect(body.exercises[0]?.exerciseId).toBe(benchPressId);
  });
});

async function cleanupTestRows(prismaService: PrismaService): Promise<void> {
  await prismaService.idempotencyKey.deleteMany({
    where: { userId: TEST_USER_ID },
  });
  await prismaService.personalRecordHistory.deleteMany({
    where: { userId: TEST_USER_ID },
  });
  await prismaService.personalRecord.deleteMany({
    where: { userId: TEST_USER_ID },
  });

  const sessions = await prismaService.workoutSession.findMany({
    where: { userId: TEST_USER_ID },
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
    where: { userId: TEST_USER_ID },
  });
}
