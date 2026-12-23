import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { WorkoutHistoryResponse } from '../src/modules/workout-history/workout-history.types';

const TEST_USER_ID = '550e8400-e29b-41d4-a716-446655440044';
const OTHER_USER_ID = '550e8400-e29b-41d4-a716-446655440033';

const SESSION_SQUAT_ID = '11111111-1111-4111-8111-111111111101';
const SESSION_BENCH_ID = '11111111-1111-4111-8111-111111111102';
const SESSION_TIE_LOW_ID = '11111111-1111-4111-8111-111111111103';
const SESSION_TIE_HIGH_ID = '11111111-1111-4111-8111-111111111104';
const SESSION_BOUNDARY_ID = '11111111-1111-4111-8111-111111111105';
const SESSION_NEXT_DAY_ID = '11111111-1111-4111-8111-111111111106';
const SESSION_DELETED_ID = '11111111-1111-4111-8111-111111111107';
const SESSION_PERCENT_ID = '11111111-1111-4111-8111-111111111108';
const SESSION_UNDERSCORE_ID = '11111111-1111-4111-8111-111111111109';
const SESSION_PUSH_UP_ID = '11111111-1111-4111-8111-111111111110';
const SESSION_OTHER_USER_ID = '11111111-1111-4111-8111-111111111111';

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

describe('GET /api/v1/users/:userId/workouts (e2e)', () => {
  let app: INestApplication | undefined;
  let prismaService: PrismaService | undefined;
  let benchPressId: string | undefined;
  let backSquatId: string | undefined;
  let pushUpId: string | undefined;
  let chestMuscleGroupId: string | undefined;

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
    const backSquat = await initializedPrisma.exercise.findUnique({
      where: { code: 'BACK_SQUAT' },
    });
    const pushUp = await initializedPrisma.exercise.findUnique({
      where: { code: 'PUSH_UP' },
    });
    const chest = await initializedPrisma.muscleGroup.findUnique({
      where: { code: 'CHEST' },
    });

    benchPressId = benchPress?.id;
    backSquatId = backSquat?.id;
    pushUpId = pushUp?.id;
    chestMuscleGroupId = chest?.id;

    await cleanupTestRows(initializedPrisma);
    await seedHistoryFixtures(initializedPrisma, {
      benchPressId: benchPressId ?? '',
      backSquatId: backSquatId ?? '',
      pushUpId: pushUpId ?? '',
    });
  });

  afterAll(async () => {
    if (prismaService) {
      await cleanupTestRows(prismaService);
    }

    if (app) {
      await app.close();
    }
  });

  it('excludes soft-deleted sessions and scopes results to the path userId', async () => {
    const body = await getHistory();
    const sessionIds = body.data.map((session) => session.id);

    expect(sessionIds).not.toContain(SESSION_DELETED_ID);
    expect(sessionIds).not.toContain(SESSION_OTHER_USER_ID);
    expect(sessionIds).toContain(SESSION_BENCH_ID);
  });

  it('matches exercise names case-insensitively and treats LIKE wildcards as literals', async () => {
    const benchBody = await getHistory({ exerciseName: 'bench' });
    expect(
      benchBody.data.some((session) =>
        session.exercises.some(
          (exercise) => exercise.exerciseName === 'Barbell Bench Press',
        ),
      ),
    ).toBe(true);

    const percentBody = await getHistory({ exerciseName: '100%' });
    expect(percentBody.data.map((session) => session.id)).toEqual([
      SESSION_PERCENT_ID,
    ]);

    const underscoreBody = await getHistory({ exerciseName: '_' });
    expect(underscoreBody.data.map((session) => session.id)).toEqual([
      SESSION_UNDERSCORE_ID,
    ]);
  });

  it('applies UTC date-only and offset timestamp boundaries', async () => {
    const dateOnlyBody = await getHistory({
      fromDate: '2026-12-21',
      toDate: '2026-12-21',
    });
    const dateOnlyIds = dateOnlyBody.data.map((session) => session.id);
    expect(dateOnlyIds).toContain(SESSION_BOUNDARY_ID);
    expect(dateOnlyIds).not.toContain(SESSION_NEXT_DAY_ID);
    expect(dateOnlyIds).not.toContain(SESSION_SQUAT_ID);

    const offsetBody = await getHistory({
      fromDate: '2026-12-21T08:00:00+07:00',
      toDate: '2026-12-21T08:00:00+07:00',
    });
    expect(offsetBody.data.map((session) => session.id)).toEqual([
      SESSION_BENCH_ID,
    ]);
  });

  it('filters by muscle group code and UUID', async () => {
    if (!chestMuscleGroupId) {
      throw new Error('Chest muscle group was not loaded');
    }

    const byCode = await getHistory({ muscleGroup: 'chest' });
    const byUuid = await getHistory({ muscleGroup: chestMuscleGroupId });
    const codeIds = byCode.data.map((session) => session.id).sort();
    const uuidIds = byUuid.data.map((session) => session.id).sort();

    expect(codeIds).toEqual(uuidIds);
    expect(codeIds).toContain(SESSION_BENCH_ID);
    expect(codeIds).toContain(SESSION_PUSH_UP_ID);
    expect(codeIds).not.toContain(SESSION_SQUAT_ID);
  });

  it('converts display weights to lb and rejects unknown units', async () => {
    if (!app) {
      throw new Error('E2E application was not initialized');
    }

    const converted = await getHistory({
      exerciseName: 'Barbell Bench Press',
      unit: 'lb',
    });
    const benchSession = converted.data.find(
      (session) => session.id === SESSION_BENCH_ID,
    );
    expect(benchSession?.exercises[0]?.sets[0]).toMatchObject({
      weight: 220.46,
      unit: 'lb',
      originalWeight: 100,
      originalUnit: 'kg',
    });

    const server = app.getHttpServer() as App;
    const unsupported = await request(server)
      .get(`/api/v1/users/${TEST_USER_ID}/workouts`)
      .query({ unit: 'oz' })
      .expect(400);

    expect(unsupported.body).toMatchObject({
      code: 'UNSUPPORTED_UNIT',
    });
  });

  it('paginates with a cursor, tie-breaks identical timestamps by id DESC, and rejects tampered cursors', async () => {
    if (!app || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const collectedIds: string[] = [];
    let cursor: string | undefined;
    let hasMore = true;

    while (hasMore) {
      const pageQuery: Record<string, string> = { limit: '2' };
      if (cursor) {
        pageQuery.cursor = cursor;
      }
      const page = await getHistory(pageQuery);
      collectedIds.push(...page.data.map((session) => session.id));
      hasMore = page.pagination.hasMore;
      cursor = page.pagination.nextCursor ?? undefined;
      if (hasMore && !cursor) {
        throw new Error('Expected nextCursor when hasMore is true');
      }
    }

    const uniqueIds = new Set(collectedIds);
    expect(uniqueIds.size).toBe(collectedIds.length);
    expect(collectedIds).not.toContain(SESSION_DELETED_ID);

    const expectedActive = await prismaService.workoutSession.findMany({
      where: { userId: TEST_USER_ID, deletedAt: null },
      orderBy: [{ workoutDate: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    expect(collectedIds).toEqual(expectedActive.map((session) => session.id));

    const tieHighIndex = collectedIds.indexOf(SESSION_TIE_HIGH_ID);
    const tieLowIndex = collectedIds.indexOf(SESSION_TIE_LOW_ID);
    expect(tieHighIndex).toBeGreaterThanOrEqual(0);
    expect(tieLowIndex).toBe(tieHighIndex + 1);

    const server = app.getHttpServer() as App;
    const tampered = await request(server)
      .get(`/api/v1/users/${TEST_USER_ID}/workouts`)
      .query({ cursor: 'tampered-cursor' })
      .expect(400);

    expect(tampered.body).toMatchObject({
      code: 'INVALID_CURSOR',
    });
  });

  it('batch-loads child rows instead of querying per session', async () => {
    if (!prismaService) {
      throw new Error('Prisma was not initialized');
    }

    const exerciseFindMany = jest.spyOn(
      prismaService.workoutExercise,
      'findMany',
    );
    const setFindMany = jest.spyOn(prismaService.workoutSet, 'findMany');

    try {
      const body = await getHistory({ limit: '5' });
      expect(body.data.length).toBeGreaterThan(1);
      expect(exerciseFindMany).toHaveBeenCalledTimes(1);
      expect(setFindMany).toHaveBeenCalledTimes(1);
    } finally {
      exerciseFindMany.mockRestore();
      setFindMany.mockRestore();
    }
  });

  async function getHistory(
    query: Record<string, string> = {},
  ): Promise<WorkoutHistoryResponse> {
    if (!app) {
      throw new Error('E2E application was not initialized');
    }

    const server = app.getHttpServer() as App;
    const response = await request(server)
      .get(`/api/v1/users/${TEST_USER_ID}/workouts`)
      .query(query)
      .expect(200);

    return response.body as WorkoutHistoryResponse;
  }
});

async function seedHistoryFixtures(
  prismaService: PrismaService,
  catalog: {
    benchPressId: string;
    backSquatId: string;
    pushUpId: string;
  },
): Promise<void> {
  if (!catalog.benchPressId || !catalog.backSquatId || !catalog.pushUpId) {
    throw new Error('Seed catalog exercises were not found');
  }

  await insertSession(prismaService, {
    id: SESSION_SQUAT_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-20T10:00:00.000Z'),
    exerciseId: catalog.backSquatId,
    exerciseNameSnapshot: 'Back Squat',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '140.0000',
    originalUnit: 'kg',
    weightKg: '140.0000',
  });
  await insertSession(prismaService, {
    id: SESSION_BENCH_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-21T01:00:00.000Z'),
    exerciseId: catalog.benchPressId,
    exerciseNameSnapshot: 'Barbell Bench Press',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '100.0000',
    originalUnit: 'kg',
    weightKg: '100.0000',
  });
  await insertSession(prismaService, {
    id: SESSION_TIE_LOW_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-21T04:00:00.000Z'),
    exerciseId: catalog.benchPressId,
    exerciseNameSnapshot: 'Barbell Bench Press',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '80.0000',
    originalUnit: 'kg',
    weightKg: '80.0000',
  });
  await insertSession(prismaService, {
    id: SESSION_TIE_HIGH_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-21T04:00:00.000Z'),
    exerciseId: catalog.benchPressId,
    exerciseNameSnapshot: 'Barbell Bench Press',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '85.0000',
    originalUnit: 'kg',
    weightKg: '85.0000',
  });
  await insertSession(prismaService, {
    id: SESSION_BOUNDARY_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-21T23:59:59.999Z'),
    exerciseId: catalog.pushUpId,
    exerciseNameSnapshot: 'Push-Up',
    exerciseTypeSnapshot: 'BODYWEIGHT',
    originalWeight: '0.0000',
    originalUnit: 'kg',
    weightKg: '0.0000',
    reps: 12,
  });
  await insertSession(prismaService, {
    id: SESSION_NEXT_DAY_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-22T00:00:00.000Z'),
    exerciseId: catalog.backSquatId,
    exerciseNameSnapshot: 'Back Squat',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '150.0000',
    originalUnit: 'kg',
    weightKg: '150.0000',
  });
  await insertSession(prismaService, {
    id: SESSION_DELETED_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-21T12:00:00.000Z'),
    exerciseId: catalog.benchPressId,
    exerciseNameSnapshot: 'Barbell Bench Press',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '90.0000',
    originalUnit: 'kg',
    weightKg: '90.0000',
    deletedAt: new Date('2026-12-21T13:00:00.000Z'),
  });
  await insertSession(prismaService, {
    id: SESSION_PERCENT_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-19T09:00:00.000Z'),
    exerciseId: catalog.benchPressId,
    exerciseNameSnapshot: 'Lift 100% Special',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '60.0000',
    originalUnit: 'kg',
    weightKg: '60.0000',
  });
  await insertSession(prismaService, {
    id: SESSION_UNDERSCORE_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-19T08:00:00.000Z'),
    exerciseId: catalog.benchPressId,
    exerciseNameSnapshot: 'Press_A',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '50.0000',
    originalUnit: 'kg',
    weightKg: '50.0000',
  });
  await insertSession(prismaService, {
    id: SESSION_PUSH_UP_ID,
    userId: TEST_USER_ID,
    workoutDate: new Date('2026-12-18T07:00:00.000Z'),
    exerciseId: catalog.pushUpId,
    exerciseNameSnapshot: 'Push-Up',
    exerciseTypeSnapshot: 'BODYWEIGHT',
    originalWeight: '0.0000',
    originalUnit: 'kg',
    weightKg: '0.0000',
    reps: 15,
  });
  await insertSession(prismaService, {
    id: SESSION_OTHER_USER_ID,
    userId: OTHER_USER_ID,
    workoutDate: new Date('2026-12-21T01:00:00.000Z'),
    exerciseId: catalog.benchPressId,
    exerciseNameSnapshot: 'Barbell Bench Press',
    exerciseTypeSnapshot: 'WEIGHTED',
    originalWeight: '70.0000',
    originalUnit: 'kg',
    weightKg: '70.0000',
  });
}

async function insertSession(
  prismaService: PrismaService,
  input: {
    id: string;
    userId: string;
    workoutDate: Date;
    exerciseId: string;
    exerciseNameSnapshot: string;
    exerciseTypeSnapshot: string;
    originalWeight: string;
    originalUnit: string;
    weightKg: string;
    reps?: number;
    deletedAt?: Date;
  },
): Promise<void> {
  const workoutExerciseId = input.id.replace(
    '11111111-1111-4111-8111-',
    '22222222-2222-4222-8222-',
  );

  await prismaService.workoutSession.create({
    data: {
      id: input.id,
      userId: input.userId,
      workoutDate: input.workoutDate,
      sourceType: 'MANUAL',
      deletedAt: input.deletedAt,
    },
  });

  await prismaService.workoutExercise.create({
    data: {
      id: workoutExerciseId,
      workoutSessionId: input.id,
      exerciseId: input.exerciseId,
      exerciseNameSnapshot: input.exerciseNameSnapshot,
      exerciseTypeSnapshot: input.exerciseTypeSnapshot,
      position: 1,
    },
  });

  await prismaService.workoutSet.create({
    data: {
      workoutExerciseId,
      workoutSessionId: input.id,
      setNumber: 1,
      reps: input.reps ?? 8,
      originalWeight: new Prisma.Decimal(input.originalWeight),
      originalUnit: input.originalUnit,
      weightKg: new Prisma.Decimal(input.weightKg),
    },
  });
}

async function cleanupTestRows(prismaService: PrismaService): Promise<void> {
  const sessions = await prismaService.workoutSession.findMany({
    where: { userId: { in: [TEST_USER_ID, OTHER_USER_ID] } },
    select: { id: true },
  });
  const sessionIds = sessions.map((session) => session.id);
  if (sessionIds.length === 0) {
    return;
  }

  await prismaService.workoutSet.deleteMany({
    where: { workoutSessionId: { in: sessionIds } },
  });
  await prismaService.workoutExercise.deleteMany({
    where: { workoutSessionId: { in: sessionIds } },
  });
  await prismaService.workoutSession.deleteMany({
    where: { userId: { in: [TEST_USER_ID, OTHER_USER_ID] } },
  });
}
