import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';

const TEST_USER_ID = '550e8400-e29b-41d4-a716-446655440088';
const OTHER_USER_ID = '550e8400-e29b-41d4-a716-446655440077';
const UNKNOWN_EXERCISE_ID = '00000000-0000-4000-8000-000000000088';
const CONCURRENT_USER_ID = '550e8400-e29b-41d4-a716-446655440066';
const RETRY_USER_ID = '550e8400-e29b-41d4-a716-446655440055';
const TEST_USER_IDS = [
  TEST_USER_ID,
  OTHER_USER_ID,
  CONCURRENT_USER_ID,
  RETRY_USER_ID,
];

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

describe('POST /api/v1/workouts idempotency (e2e)', () => {
  let app: INestApplication | undefined;
  let prismaService: PrismaService | undefined;
  let benchPressId: string | undefined;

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
    benchPressId = benchPress?.id;
  });

  afterAll(async () => {
    if (prismaService) {
      await cleanupTestRows(prismaService);
    }

    if (app) {
      await app.close();
    }
  });

  function buildPayload(
    userId: string,
    exerciseId: string,
    weight = 80,
  ): Record<string, unknown> {
    return {
      userId,
      workoutDate: '2026-12-21T08:00:00+07:00',
      sourceType: 'MANUAL',
      exercises: [
        {
          exerciseId,
          sets: [{ reps: 8, weight, unit: 'kg' }],
        },
      ],
    };
  }

  it('replays the same key and payload without creating a second session', async () => {
    if (!app || !prismaService || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    const payload = buildPayload(TEST_USER_ID, benchPressId);
    const firstResponse = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'idem-replay-001')
      .send(payload)
      .expect(201);

    const secondResponse = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'idem-replay-001')
      .send(payload)
      .expect(201);

    const firstBody = firstResponse.body as { id: string };
    const secondBody = secondResponse.body as { id: string };
    expect(secondBody.id).toBe(firstBody.id);
    expect(secondResponse.headers['x-idempotency-replay']).toBe('true');

    const sessionCount = await prismaService.workoutSession.count({
      where: { userId: TEST_USER_ID },
    });
    expect(sessionCount).toBe(1);
  });

  it('returns 409 when the same key is reused with a different payload', async () => {
    if (!app || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    const response = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'idem-replay-001')
      .send(buildPayload(TEST_USER_ID, benchPressId, 90))
      .expect(409);

    const body = response.body as { code: string };
    expect(body.code).toBe('IDEMPOTENCY_KEY_PAYLOAD_MISMATCH');
  });

  it('scopes the same key independently per userId', async () => {
    if (!app || !prismaService || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    const response = await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'idem-replay-001')
      .send(buildPayload(OTHER_USER_ID, benchPressId))
      .expect(201);

    const body = response.body as { userId: string };
    expect(body.userId).toBe(OTHER_USER_ID);

    const otherUserSessions = await prismaService.workoutSession.count({
      where: { userId: OTHER_USER_ID },
    });
    expect(otherUserSessions).toBe(1);
  });

  it('collapses 8 concurrent identical requests onto one session', async () => {
    if (!app || !prismaService || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;
    const payload = buildPayload(CONCURRENT_USER_ID, benchPressId, 70);

    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        request(server)
          .post('/api/v1/workouts')
          .set('Idempotency-Key', 'idem-concurrent-001')
          .send(payload),
      ),
    );

    expect(responses.every((response) => response.status === 201)).toBe(true);

    const sessionIds = new Set(
      responses.map((response) => (response.body as { id: string }).id),
    );
    expect(sessionIds.size).toBe(1);

    const sessionCount = await prismaService.workoutSession.count({
      where: { userId: CONCURRENT_USER_ID },
    });
    const keyRows = await prismaService.idempotencyKey.findMany({
      where: {
        userId: CONCURRENT_USER_ID,
        idempotencyKey: 'idem-concurrent-001',
      },
    });

    expect(sessionCount).toBe(1);
    expect(keyRows).toHaveLength(1);
    expect(keyRows[0]?.status).toBe('COMPLETED');
  });

  it('rolls back a failed idempotent write and allows a retry', async () => {
    if (!app || !prismaService || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const originalTransaction = prismaService.$transaction.bind(prismaService);
    const transactionSpy = jest
      .spyOn(prismaService, '$transaction')
      .mockImplementation((callback: unknown) => {
        if (typeof callback !== 'function') {
          throw new Error('Expected interactive Prisma transaction callback');
        }

        return originalTransaction(async (tx) => {
          await (callback as (tx: unknown) => Promise<unknown>)(tx);
          throw new Error('forced idempotent write failure');
        });
      });

    const server = app.getHttpServer() as App;
    try {
      await request(server)
        .post('/api/v1/workouts')
        .set('Idempotency-Key', 'idem-retry-001')
        .send(buildPayload(RETRY_USER_ID, benchPressId, 65))
        .expect(500);
    } finally {
      transactionSpy.mockRestore();
    }

    const keysAfterFailure = await prismaService.idempotencyKey.count({
      where: { userId: RETRY_USER_ID },
    });
    const sessionsAfterFailure = await prismaService.workoutSession.count({
      where: { userId: RETRY_USER_ID },
    });
    expect(keysAfterFailure).toBe(0);
    expect(sessionsAfterFailure).toBe(0);

    await request(server)
      .post('/api/v1/workouts')
      .set('Idempotency-Key', 'idem-retry-001')
      .send(buildPayload(RETRY_USER_ID, benchPressId, 65))
      .expect(201);
  });

  it('emits custom error codes and accepts uppercase exercise UUIDs', async () => {
    if (!app || !benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const server = app.getHttpServer() as App;

    const unknownResponse = await request(server)
      .post('/api/v1/workouts')
      .send(buildPayload(TEST_USER_ID, UNKNOWN_EXERCISE_ID))
      .expect(422);
    expect((unknownResponse.body as { code: string }).code).toBe(
      'EXERCISE_NOT_FOUND_OR_INACTIVE',
    );

    const unitResponse = await request(server)
      .post('/api/v1/workouts')
      .send({
        userId: TEST_USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseId: benchPressId,
            sets: [{ reps: 8, weight: 80, unit: 'oz' }],
          },
        ],
      })
      .expect(400);
    expect((unitResponse.body as { code: string }).code).toBe(
      'UNSUPPORTED_UNIT',
    );

    await request(server)
      .post('/api/v1/workouts')
      .send(buildPayload(TEST_USER_ID, benchPressId.toUpperCase(), 55))
      .expect(201);
  });
});

async function cleanupTestRows(prismaService: PrismaService): Promise<void> {
  for (const userId of TEST_USER_IDS) {
    await cleanupUserRows(prismaService, userId);
  }
}

async function cleanupUserRows(
  prismaService: PrismaService,
  userId: string,
): Promise<void> {
  await prismaService.idempotencyKey.deleteMany({
    where: { userId },
  });
  await prismaService.personalRecordHistory.deleteMany({
    where: { userId },
  });
  await prismaService.personalRecord.deleteMany({
    where: { userId },
  });

  const sessions = await prismaService.workoutSession.findMany({
    where: { userId },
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
    where: { userId },
  });
}
