import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';

const CROSS_ORDER_USER_ID = 'cccccccc-0000-4000-8000-000000000001';
const IDEMPOTENCY_STORM_USER_ID = 'cccccccc-0000-4000-8000-000000000002';
const DELETE_POST_USER_IDS = [
  'cccccccc-0000-4000-8000-000000000011',
  'cccccccc-0000-4000-8000-000000000012',
  'cccccccc-0000-4000-8000-000000000013',
  'cccccccc-0000-4000-8000-000000000014',
  'cccccccc-0000-4000-8000-000000000015',
];
const MULTI_DELETE_USER_ID = 'cccccccc-0000-4000-8000-000000000021';
const TEST_USER_IDS = [
  CROSS_ORDER_USER_ID,
  IDEMPOTENCY_STORM_USER_ID,
  ...DELETE_POST_USER_IDS,
  MULTI_DELETE_USER_ID,
];

type WorkoutResponse = {
  id: string;
  newPersonalRecords: Array<{
    exerciseId: string;
    metricType: string;
    value: number;
  }>;
  anomaliesFlagged: unknown[];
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
  process.env.RATE_LIMIT_MAX = '10000';
}

describe('Concurrency stress suite (e2e)', () => {
  let app: INestApplication | undefined;
  let prismaService: PrismaService | undefined;
  let benchPressId: string | undefined;
  let backSquatId: string | undefined;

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
    await cleanupTestRows(initializedPrisma);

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
  });

  afterAll(async () => {
    if (prismaService) {
      await cleanupTestRows(prismaService);
    }
    if (app) {
      await app.close();
    }
  });

  it('serializes 12 cross-order concurrent POSTs without deadlocks and keeps global PR maxima', async () => {
    const { server, prisma, benchId, squatId } = requireFixtures();
    const responses = await Promise.all(
      Array.from({ length: 12 }, (_value, index) => {
        const benchFirst = index % 2 === 0;
        const benchWeight = 80 + index;
        const squatWeight = 90 + index;
        const exercises = benchFirst
          ? [
              {
                exerciseId: benchId,
                sets: [{ reps: 5, weight: benchWeight, unit: 'kg' }],
              },
              {
                exerciseId: squatId,
                sets: [{ reps: 5, weight: squatWeight, unit: 'kg' }],
              },
            ]
          : [
              {
                exerciseId: squatId,
                sets: [{ reps: 5, weight: squatWeight, unit: 'kg' }],
              },
              {
                exerciseId: benchId,
                sets: [{ reps: 5, weight: benchWeight, unit: 'kg' }],
              },
            ];

        return request(server)
          .post('/api/v1/workouts')
          .send({
            userId: CROSS_ORDER_USER_ID,
            workoutDate: `2026-12-21T08:${String(index).padStart(2, '0')}:00.000Z`,
            exercises,
          });
      }),
    );

    assertNoDeadlocks(responses);
    expect(responses.every((response) => response.status === 201)).toBe(true);

    const sessionCount = await prisma.workoutSession.count({
      where: { userId: CROSS_ORDER_USER_ID, deletedAt: null },
    });
    expect(sessionCount).toBe(12);

    const benchSnapshot = await prisma.personalRecord.findUnique({
      where: {
        userId_exerciseId_metricType: {
          userId: CROSS_ORDER_USER_ID,
          exerciseId: benchId,
          metricType: 'MAX_WEIGHT',
        },
      },
    });
    const squatSnapshot = await prisma.personalRecord.findUnique({
      where: {
        userId_exerciseId_metricType: {
          userId: CROSS_ORDER_USER_ID,
          exerciseId: squatId,
          metricType: 'MAX_WEIGHT',
        },
      },
    });

    expect(benchSnapshot?.bestValue.toFixed(4)).toBe('91.0000');
    expect(squatSnapshot?.bestValue.toFixed(4)).toBe('101.0000');
    expect(benchSnapshot?.isActive).toBe(true);
    expect(squatSnapshot?.isActive).toBe(true);
  });

  it('collapses a 12-request idempotency storm onto one session and consistent PR/anomaly counts', async () => {
    const { server, prisma, benchId } = requireFixtures();
    const payload = {
      userId: IDEMPOTENCY_STORM_USER_ID,
      workoutDate: '2026-12-21T09:00:00.000Z',
      exercises: [
        {
          exerciseId: benchId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    };

    const responses = await Promise.all(
      Array.from({ length: 12 }, () =>
        request(server)
          .post('/api/v1/workouts')
          .set('Idempotency-Key', 'concurrency-storm-001')
          .send(payload),
      ),
    );

    assertNoDeadlocks(responses);
    expect(responses.every((response) => response.status === 201)).toBe(true);

    const sessionIds = new Set(
      responses.map((response) => (response.body as WorkoutResponse).id),
    );
    expect(sessionIds.size).toBe(1);

    const sessionCount = await prisma.workoutSession.count({
      where: { userId: IDEMPOTENCY_STORM_USER_ID },
    });
    const keyRows = await prisma.idempotencyKey.findMany({
      where: {
        userId: IDEMPOTENCY_STORM_USER_ID,
        idempotencyKey: 'concurrency-storm-001',
      },
    });
    const personalRecordCount = await prisma.personalRecord.count({
      where: { userId: IDEMPOTENCY_STORM_USER_ID },
    });
    const historyCount = await prisma.personalRecordHistory.count({
      where: { userId: IDEMPOTENCY_STORM_USER_ID },
    });
    const anomalyCount = await prisma.workoutAnomaly.count({
      where: {
        workoutSession: { userId: IDEMPOTENCY_STORM_USER_ID },
      },
    });

    expect(sessionCount).toBe(1);
    expect(keyRows).toHaveLength(1);
    expect(keyRows[0]?.status).toBe('COMPLETED');
    expect(personalRecordCount).toBeGreaterThan(0);
    expect(historyCount).toBe(personalRecordCount);
    expect(anomalyCount).toBe(0);
  });

  it('keeps MAX_WEIGHT at 95 kg when DELETE 100 kg races POST 95 kg', async () => {
    const { server, prisma, benchId } = requireFixtures();

    for (const userId of DELETE_POST_USER_IDS) {
      const secondBest = await postWeightedSession(
        server,
        userId,
        benchId,
        80,
        '2026-12-20T08:00:00.000Z',
      );
      const currentBest = await postWeightedSession(
        server,
        userId,
        benchId,
        100,
        '2026-12-21T08:00:00.000Z',
      );
      expect(secondBest.id).toBeDefined();

      const [deleteResponse, postResponse] = await Promise.all([
        request(server).delete(`/api/v1/workouts/${currentBest.id}`),
        request(server)
          .post('/api/v1/workouts')
          .send({
            userId,
            workoutDate: '2026-12-22T08:00:00.000Z',
            exercises: [
              {
                exerciseId: benchId,
                sets: [{ reps: 5, weight: 95, unit: 'kg' }],
              },
            ],
          }),
      ]);

      assertNoDeadlocks([deleteResponse, postResponse]);
      expect(deleteResponse.status).toBe(200);
      expect(postResponse.status).toBe(201);

      const snapshot = await prisma.personalRecord.findUnique({
        where: {
          userId_exerciseId_metricType: {
            userId,
            exerciseId: benchId,
            metricType: 'MAX_WEIGHT',
          },
        },
      });
      expect(snapshot?.isActive).toBe(true);
      expect(snapshot?.bestValue.toFixed(4)).toBe('95.0000');
    }
  });

  it('rebuilds MAX_WEIGHT to 80 kg after concurrent deletes of the 100 kg and 90 kg sessions', async () => {
    const { server, prisma, benchId } = requireFixtures();
    const session80 = await postWeightedSession(
      server,
      MULTI_DELETE_USER_ID,
      benchId,
      80,
      '2026-12-20T08:00:00.000Z',
    );
    const session90 = await postWeightedSession(
      server,
      MULTI_DELETE_USER_ID,
      benchId,
      90,
      '2026-12-21T08:00:00.000Z',
    );
    const session100 = await postWeightedSession(
      server,
      MULTI_DELETE_USER_ID,
      benchId,
      100,
      '2026-12-22T08:00:00.000Z',
    );

    const deleteResponses = await Promise.all([
      request(server).delete(`/api/v1/workouts/${session100.id}`),
      request(server).delete(`/api/v1/workouts/${session90.id}`),
    ]);

    assertNoDeadlocks(deleteResponses);
    expect(deleteResponses.every((response) => response.status === 200)).toBe(
      true,
    );

    const snapshot = await prisma.personalRecord.findUnique({
      where: {
        userId_exerciseId_metricType: {
          userId: MULTI_DELETE_USER_ID,
          exerciseId: benchId,
          metricType: 'MAX_WEIGHT',
        },
      },
    });
    expect(snapshot?.isActive).toBe(true);
    expect(snapshot?.bestValue.toFixed(4)).toBe('80.0000');

    const remainingSessions = await prisma.workoutSession.findMany({
      where: { userId: MULTI_DELETE_USER_ID },
      select: { id: true, deletedAt: true },
    });
    expect(remainingSessions).toHaveLength(3);
    expect(
      remainingSessions.filter((session) => session.deletedAt !== null),
    ).toHaveLength(2);
    expect(
      remainingSessions.find((session) => session.id === session80.id)
        ?.deletedAt,
    ).toBeNull();

    const remainingSets = await prisma.workoutSet.count({
      where: { workoutSession: { userId: MULTI_DELETE_USER_ID } },
    });
    const historyCount = await prisma.personalRecordHistory.count({
      where: { userId: MULTI_DELETE_USER_ID },
    });
    expect(remainingSets).toBe(3);
    expect(historyCount).toBeGreaterThan(0);
  });

  function requireFixtures(): {
    server: App;
    prisma: PrismaService;
    benchId: string;
    squatId: string;
  } {
    if (!app || !prismaService || !benchPressId || !backSquatId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    return {
      server: app.getHttpServer() as App,
      prisma: prismaService,
      benchId: benchPressId,
      squatId: backSquatId,
    };
  }
});

async function postWeightedSession(
  server: App,
  userId: string,
  exerciseId: string,
  weight: number,
  workoutDate: string,
): Promise<WorkoutResponse> {
  const response = await request(server)
    .post('/api/v1/workouts')
    .send({
      userId,
      workoutDate,
      exercises: [
        {
          exerciseId,
          sets: [{ reps: 5, weight, unit: 'kg' }],
        },
      ],
    })
    .expect(201);

  return response.body as WorkoutResponse;
}

function assertNoDeadlocks(
  responses: Array<{ status: number; body: unknown; text?: string }>,
): void {
  for (const response of responses) {
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('40P01');
    expect(serialized.toLowerCase()).not.toContain('deadlock');
    expect(response.status).not.toBe(500);
  }
}

async function cleanupTestRows(prismaService: PrismaService): Promise<void> {
  const testSessionFilter = {
    workoutSession: { userId: { in: TEST_USER_IDS } },
  };

  await prismaService.workoutAnomaly.deleteMany({
    where: testSessionFilter,
  });
  await prismaService.personalRecordHistory.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prismaService.personalRecord.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prismaService.idempotencyKey.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prismaService.workoutSet.deleteMany({
    where: testSessionFilter,
  });
  await prismaService.workoutExercise.deleteMany({
    where: testSessionFilter,
  });
  await prismaService.workoutSession.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
}
