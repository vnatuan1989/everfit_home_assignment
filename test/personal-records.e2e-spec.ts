import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { PersonalRecordsService } from '../src/modules/personal-records/personal-records.service';

const SNAPSHOT_USER_ID = '550e8400-e29b-41d4-a716-446655440014';
const COMPARE_USER_ID = '550e8400-e29b-41d4-a716-446655440013';
const NON_PR_DELETE_USER_ID = '550e8400-e29b-41d4-a716-446655440012';
const WEIGHTED_REBUILD_USER_ID = '550e8400-e29b-41d4-a716-446655440011';
const BODYWEIGHT_REBUILD_USER_ID = '550e8400-e29b-41d4-a716-446655440010';
const LAST_SESSION_USER_ID = '550e8400-e29b-41d4-a716-446655440009';
const TIE_REBUILD_USER_ID = '550e8400-e29b-41d4-a716-446655440008';
const ROLLBACK_USER_ID = '550e8400-e29b-41d4-a716-446655440007';
const CONCURRENT_DELETE_USER_ID = '550e8400-e29b-41d4-a716-446655440006';
const CONCURRENT_MIXED_USER_ID = '550e8400-e29b-41d4-a716-446655440005';
const EMPTY_USER_ID = '550e8400-e29b-41d4-a716-446655440004';
const UPPERCASE_UUID_USER_ID = '550e8400-e29b-41d4-a716-446655440003';
const UPPERCASE_SESSION_DELETE_USER_ID = '550e8400-e29b-41d4-a716-446655440002';
const TEST_USER_IDS = [
  SNAPSHOT_USER_ID,
  COMPARE_USER_ID,
  NON_PR_DELETE_USER_ID,
  WEIGHTED_REBUILD_USER_ID,
  BODYWEIGHT_REBUILD_USER_ID,
  LAST_SESSION_USER_ID,
  TIE_REBUILD_USER_ID,
  ROLLBACK_USER_ID,
  CONCURRENT_DELETE_USER_ID,
  CONCURRENT_MIXED_USER_ID,
  EMPTY_USER_ID,
  UPPERCASE_UUID_USER_ID,
  UPPERCASE_SESSION_DELETE_USER_ID,
];

type WorkoutResponse = {
  id: string;
};

type SnapshotMetric = {
  value: number;
  unit: string;
};

type SnapshotResponse = {
  userId: string;
  displayUnit: string;
  records: Array<{
    exerciseId: string;
    metrics: Record<string, SnapshotMetric>;
  }> | null;
};

type HistoryResponse = {
  userId: string;
  exerciseId: string;
  data: Array<{
    unit: string;
    value: number;
    sourceSessionId: string;
    invalidatedAt: string | null;
  }>;
};

type CompareResponse = {
  userId: string;
  exerciseId: string;
  currentPeriod: { from: string; to: string };
  previousPeriod: { from: string; to: string };
  comparison: Record<
    string,
    {
      current: { value: number; sourceSessionId: string } | null;
      previous: { value: number } | null;
      delta: number | null;
      deltaPercent: number | null;
      isAllTimePR: boolean;
    }
  >;
  message: string | null;
};

type WorkoutHistoryResponse = {
  data: Array<{ id: string }>;
};

type DeleteResponse = {
  recomputedPersonalRecords: Array<{
    metricType: string;
    status: string;
    newBestValueKg: number | null;
  }>;
};

type ErrorResponse = {
  code: string;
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

describe('Personal records endpoints and soft delete (e2e)', () => {
  let app: INestApplication | undefined;
  let prismaService: PrismaService | undefined;
  let personalRecordsService: PersonalRecordsService | undefined;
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
    personalRecordsService = app.get(PersonalRecordsService);
    benchPressId = (
      await initializedPrisma.exercise.findUnique({
        where: { code: 'BARBELL_BENCH_PRESS' },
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

  it('returns active snapshots and history, converts kg to lb, and keeps reps unchanged', async () => {
    if (!benchPressId || !pushUpId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    await postWorkout(SNAPSHOT_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
        {
          exerciseId: pushUpId,
          sets: [{ reps: 20, weight: 0, unit: 'kg' }],
        },
      ],
    });

    const emptySnapshot = await getJson<SnapshotResponse>(
      `/api/v1/users/${EMPTY_USER_ID}/personal-records`,
    );
    expect(emptySnapshot.records).toBeNull();

    const snapshot = await getJson<SnapshotResponse>(
      `/api/v1/users/${SNAPSHOT_USER_ID}/personal-records?exerciseId=${benchPressId}&unit=kg`,
    );
    expect(snapshot.displayUnit).toBe('kg');
    expect(snapshot.records).toHaveLength(1);
    expect(snapshot.records?.[0]?.metrics.MAX_WEIGHT).toMatchObject({
      value: 100,
      unit: 'kg',
    });
    expect(snapshot.records?.[0]?.metrics.MAX_SET_VOLUME?.unit).toBe('kg_reps');

    const poundSnapshot = await getJson<SnapshotResponse>(
      `/api/v1/users/${SNAPSHOT_USER_ID}/personal-records?exerciseCode=BARBELL_BENCH_PRESS&unit=lb`,
    );
    expect(poundSnapshot.records?.[0]?.metrics.MAX_WEIGHT?.unit).toBe('lb');
    expect(poundSnapshot.records?.[0]?.metrics.MAX_WEIGHT?.value).toBe(220.46);
    expect(poundSnapshot.records?.[0]?.metrics.MAX_SET_VOLUME?.unit).toBe(
      'lb_reps',
    );

    const bodyweightSnapshot = await getJson<SnapshotResponse>(
      `/api/v1/users/${SNAPSHOT_USER_ID}/personal-records?exerciseId=${pushUpId}&unit=lb`,
    );
    expect(bodyweightSnapshot.records?.[0]?.metrics.MAX_REPS).toMatchObject({
      value: 20,
      unit: 'reps',
    });

    const history = await getJson<HistoryResponse>(
      `/api/v1/users/${SNAPSHOT_USER_ID}/personal-records/history?exerciseId=${benchPressId}&metricType=MAX_WEIGHT&unit=lb`,
    );
    expect(history.data).toHaveLength(1);
    expect(history.data[0]?.unit).toBe('lb');
    expect(history.data[0]?.value).toBe(220.46);

    const unsupported = await request(getServer())
      .get(`/api/v1/users/${SNAPSHOT_USER_ID}/personal-records?unit=stone`)
      .expect(400);
    expect((unsupported.body as ErrorResponse).code).toBe('UNSUPPORTED_UNIT');
  });

  it('compares Period-Best values, excludes deleted sessions, and rejects invalid ranges', async () => {
    if (!benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    await postWorkout(COMPARE_USER_ID, {
      workoutDate: '2026-11-20T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 95, unit: 'kg' }],
        },
      ],
    });
    const currentSession = await postWorkout(COMPARE_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });
    const deletedCurrent = await postWorkout(COMPARE_USER_ID, {
      workoutDate: '2026-12-15T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 110, unit: 'kg' }],
        },
      ],
    });
    await request(getServer())
      .delete(`/api/v1/workouts/${deletedCurrent.id}`)
      .expect(200);

    const comparison = await getJson<CompareResponse>(
      `/api/v1/users/${COMPARE_USER_ID}/personal-records/compare?exerciseId=${benchPressId}&currentFrom=2026-12-01&currentTo=2026-12-31&previousFrom=2026-11-01&previousTo=2026-11-30&unit=kg`,
    );
    expect(comparison.currentPeriod).toEqual({
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-31T23:59:59.999Z',
    });
    expect(comparison.comparison.MAX_WEIGHT?.current).toMatchObject({
      value: 100,
      sourceSessionId: currentSession.id,
    });
    expect(comparison.comparison.MAX_WEIGHT?.previous).toMatchObject({
      value: 95,
    });
    expect(comparison.comparison.MAX_WEIGHT?.delta).toBe(5);
    expect(comparison.comparison.MAX_WEIGHT?.deltaPercent).toBe(5.26);
    expect(comparison.comparison.MAX_WEIGHT?.isAllTimePR).toBe(true);

    const emptyPeriod = await getJson<CompareResponse>(
      `/api/v1/users/${COMPARE_USER_ID}/personal-records/compare?exerciseId=${benchPressId}&currentFrom=2026-10-01&currentTo=2026-10-31&previousFrom=2026-11-01&previousTo=2026-11-30`,
    );
    expect(emptyPeriod.comparison.MAX_WEIGHT?.current).toBeNull();
    expect(emptyPeriod.comparison.MAX_WEIGHT?.delta).toBeNull();
    expect(emptyPeriod.comparison.MAX_WEIGHT?.deltaPercent).toBeNull();
    expect(emptyPeriod.message).toBeTruthy();

    const invertedRange = await request(getServer())
      .get(
        `/api/v1/users/${COMPARE_USER_ID}/personal-records/compare?exerciseId=${benchPressId}&currentFrom=2026-12-31&currentTo=2026-12-01&previousFrom=2026-11-01&previousTo=2026-11-30`,
      )
      .expect(400);
    expect((invertedRange.body as ErrorResponse).code).toBe(
      'INVALID_DATE_RANGE',
    );

    await request(getServer())
      .get(
        `/api/v1/users/${COMPARE_USER_ID}/personal-records/compare?exerciseId=${benchPressId}&currentFrom=2026-02-31&currentTo=2026-12-31&previousFrom=2026-11-01&previousTo=2026-11-30`,
      )
      .expect(400);
  });

  it('leaves personal records unchanged when a non-PR session is soft-deleted', async () => {
    if (!benchPressId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const bestSession = await postWorkout(NON_PR_DELETE_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });
    const weakerSession = await postWorkout(NON_PR_DELETE_USER_ID, {
      workoutDate: '2026-12-11T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 90, unit: 'kg' }],
        },
      ],
    });

    const deleteResponse = await request(getServer())
      .delete(`/api/v1/workouts/${weakerSession.id}`)
      .expect(200);
    expect(
      (deleteResponse.body as DeleteResponse).recomputedPersonalRecords,
    ).toEqual([]);

    const snapshot = await prismaService.personalRecord.findFirst({
      where: {
        userId: NON_PR_DELETE_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(snapshot?.sourceSessionId).toBe(bestSession.id);
    expect(snapshot?.bestValue.toFixed(4)).toBe('100.0000');
  });

  it('rebuilds weighted and bodyweight PRs after deleting the current PR session', async () => {
    if (!benchPressId || !pushUpId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const secondBest = await postWorkout(WEIGHTED_REBUILD_USER_ID, {
      workoutDate: '2026-12-08T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 90, unit: 'kg' }],
        },
      ],
    });
    const currentBest = await postWorkout(WEIGHTED_REBUILD_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const weightedDelete = await request(getServer())
      .delete(`/api/v1/workouts/${currentBest.id}`)
      .send({ deletionReason: 'Logged wrong weight by mistake' })
      .expect(200);
    expect(
      (weightedDelete.body as DeleteResponse).recomputedPersonalRecords.find(
        (record) => record.metricType === 'MAX_WEIGHT',
      ),
    ).toMatchObject({
      status: 'RECOMPUTED',
      newBestValueKg: 90,
    });

    const rebuiltWeighted = await prismaService.personalRecord.findFirst({
      where: {
        userId: WEIGHTED_REBUILD_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(rebuiltWeighted?.sourceSessionId).toBe(secondBest.id);
    expect(rebuiltWeighted?.isActive).toBe(true);

    const remainingSession = await prismaService.workoutSession.findUnique({
      where: { id: currentBest.id },
    });
    const remainingExercises = await prismaService.workoutExercise.count({
      where: { workoutSessionId: currentBest.id },
    });
    const remainingSets = await prismaService.workoutSet.count({
      where: { workoutSessionId: currentBest.id },
    });
    const remainingHistory = await prismaService.personalRecordHistory.count({
      where: { sourceSessionId: currentBest.id },
    });
    expect(remainingSession?.deletedAt).not.toBeNull();
    expect(remainingExercises).toBeGreaterThan(0);
    expect(remainingSets).toBeGreaterThan(0);
    expect(remainingHistory).toBeGreaterThan(0);

    const hiddenHistory = await getJson<HistoryResponse>(
      `/api/v1/users/${WEIGHTED_REBUILD_USER_ID}/personal-records/history?exerciseId=${benchPressId}`,
    );
    expect(
      hiddenHistory.data.every((row) => row.sourceSessionId !== currentBest.id),
    ).toBe(true);

    const preservedHistory = await getJson<HistoryResponse>(
      `/api/v1/users/${WEIGHTED_REBUILD_USER_ID}/personal-records/history?exerciseId=${benchPressId}&includeInvalidated=true`,
    );
    expect(
      preservedHistory.data.some(
        (row) =>
          row.sourceSessionId === currentBest.id && row.invalidatedAt !== null,
      ),
    ).toBe(true);

    const workoutHistory = await getJson<WorkoutHistoryResponse>(
      `/api/v1/users/${WEIGHTED_REBUILD_USER_ID}/workouts`,
    );
    expect(workoutHistory.data.map((session) => session.id)).toEqual([
      secondBest.id,
    ]);

    const secondBestBodyweight = await postWorkout(BODYWEIGHT_REBUILD_USER_ID, {
      workoutDate: '2026-12-08T08:00:00.000Z',
      exercises: [
        {
          exerciseId: pushUpId,
          sets: [
            { reps: 10, weight: 0, unit: 'kg' },
            { reps: 8, weight: 0, unit: 'kg' },
          ],
        },
      ],
    });
    const currentBestBodyweight = await postWorkout(
      BODYWEIGHT_REBUILD_USER_ID,
      {
        workoutDate: '2026-12-10T08:00:00.000Z',
        exercises: [
          {
            exerciseId: pushUpId,
            position: 1,
            sets: [{ reps: 12, weight: 0, unit: 'kg' }],
          },
          {
            exerciseId: pushUpId,
            position: 2,
            sets: [{ reps: 15, weight: 0, unit: 'kg' }],
          },
        ],
      },
    );

    await request(getServer())
      .delete(`/api/v1/workouts/${currentBestBodyweight.id}`)
      .expect(200);

    const rebuiltMaxReps = await prismaService.personalRecord.findFirst({
      where: {
        userId: BODYWEIGHT_REBUILD_USER_ID,
        exerciseId: pushUpId,
        metricType: 'MAX_REPS',
      },
    });
    const rebuiltSessionReps = await prismaService.personalRecord.findFirst({
      where: {
        userId: BODYWEIGHT_REBUILD_USER_ID,
        exerciseId: pushUpId,
        metricType: 'MAX_SESSION_REPS',
      },
    });
    expect(rebuiltMaxReps?.bestValue.toFixed(4)).toBe('10.0000');
    expect(rebuiltMaxReps?.sourceSessionId).toBe(secondBestBodyweight.id);
    expect(rebuiltSessionReps?.bestValue.toFixed(4)).toBe('18.0000');
  });

  it('invalidates the last remaining PR and reactivates it after a new session', async () => {
    if (!benchPressId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const onlySession = await postWorkout(LAST_SESSION_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const deleteResponse = await request(getServer())
      .delete(`/api/v1/workouts/${onlySession.id}`)
      .expect(200);
    expect(
      (deleteResponse.body as DeleteResponse).recomputedPersonalRecords.every(
        (record) => record.status === 'INVALIDATED',
      ),
    ).toBe(true);

    const invalidated = await prismaService.personalRecord.findFirst({
      where: {
        userId: LAST_SESSION_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(invalidated?.isActive).toBe(false);
    expect(invalidated?.invalidatedAt).not.toBeNull();
    expect(invalidated?.invalidationReason).toBe('SOURCE_SESSION_SOFT_DELETED');

    const snapshot = await getJson<SnapshotResponse>(
      `/api/v1/users/${LAST_SESSION_USER_ID}/personal-records?exerciseId=${benchPressId}`,
    );
    expect(snapshot.records).toBeNull();

    await postWorkout(LAST_SESSION_USER_ID, {
      workoutDate: '2026-12-12T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 80, unit: 'kg' }],
        },
      ],
    });

    const reactivated = await prismaService.personalRecord.findFirst({
      where: {
        userId: LAST_SESSION_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(reactivated?.isActive).toBe(true);
    expect(reactivated?.invalidatedAt).toBeNull();
    expect(reactivated?.bestValue.toFixed(4)).toBe('80.0000');
  });

  it('rebuilds a tied snapshot onto the remaining earlier session', async () => {
    if (!benchPressId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const earlierTied = await postWorkout(TIE_REBUILD_USER_ID, {
      workoutDate: '2026-12-08T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });
    const laterTied = await postWorkout(TIE_REBUILD_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const snapshotBefore = await prismaService.personalRecord.findFirst({
      where: {
        userId: TIE_REBUILD_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(snapshotBefore?.sourceSessionId).toBe(earlierTied.id);

    await request(getServer())
      .delete(`/api/v1/workouts/${earlierTied.id}`)
      .expect(200);

    const snapshotAfter = await prismaService.personalRecord.findFirst({
      where: {
        userId: TIE_REBUILD_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(snapshotAfter?.sourceSessionId).toBe(laterTied.id);
    expect(snapshotAfter?.bestValue.toFixed(4)).toBe('100.0000');
  });

  it('rolls back deleted_at when PR rebuild fails', async () => {
    if (!benchPressId || !prismaService || !personalRecordsService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const session = await postWorkout(ROLLBACK_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const rebuildSpy = jest
      .spyOn(personalRecordsService, 'rebuildPrsAfterSessionDelete')
      .mockRejectedValue(new Error('forced rebuild failure'));

    try {
      await request(getServer())
        .delete(`/api/v1/workouts/${session.id}`)
        .expect(500);
    } finally {
      rebuildSpy.mockRestore();
    }

    const persistedSession = await prismaService.workoutSession.findUnique({
      where: { id: session.id },
    });
    const snapshot = await prismaService.personalRecord.findFirst({
      where: {
        userId: ROLLBACK_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(persistedSession?.deletedAt).toBeNull();
    expect(snapshot?.isActive).toBe(true);
    expect(snapshot?.bestValue.toFixed(4)).toBe('100.0000');
  });

  it('returns matching PR reads when exerciseId is uppercase', async () => {
    if (!benchPressId) {
      throw new Error('E2E prerequisites were not initialized');
    }

    await postWorkout(UPPERCASE_UUID_USER_ID, {
      workoutDate: '2026-11-20T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 95, unit: 'kg' }],
        },
      ],
    });
    await postWorkout(UPPERCASE_UUID_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const uppercaseExerciseId = benchPressId.toUpperCase();
    const snapshot = await getJson<SnapshotResponse>(
      `/api/v1/users/${UPPERCASE_UUID_USER_ID}/personal-records?exerciseId=${uppercaseExerciseId}&exerciseCode=BARBELL_BENCH_PRESS`,
    );
    expect(snapshot.records).toHaveLength(1);
    expect(snapshot.records?.[0]?.exerciseId).toBe(benchPressId);
    expect(snapshot.records?.[0]?.metrics.MAX_WEIGHT).toMatchObject({
      value: 100,
      unit: 'kg',
    });

    const history = await getJson<HistoryResponse>(
      `/api/v1/users/${UPPERCASE_UUID_USER_ID}/personal-records/history?exerciseId=${uppercaseExerciseId}`,
    );
    expect(history.exerciseId).toBe(benchPressId);
    expect(history.data.length).toBeGreaterThan(0);

    const comparison = await getJson<CompareResponse>(
      `/api/v1/users/${UPPERCASE_UUID_USER_ID}/personal-records/compare?exerciseId=${uppercaseExerciseId}&currentFrom=2026-12-01&currentTo=2026-12-31&previousFrom=2026-11-01&previousTo=2026-11-30&unit=kg`,
    );
    expect(comparison.exerciseId).toBe(benchPressId);
    expect(comparison.comparison.MAX_WEIGHT?.current).not.toBeNull();
    expect(comparison.comparison.MAX_WEIGHT?.previous).not.toBeNull();
    expect(comparison.comparison.MAX_WEIGHT?.current?.value).toBe(100);
    expect(comparison.comparison.MAX_WEIGHT?.previous?.value).toBe(95);
  });

  it('rebuilds personal records when DELETE uses an uppercase sessionId', async () => {
    if (!benchPressId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const secondBest = await postWorkout(UPPERCASE_SESSION_DELETE_USER_ID, {
      workoutDate: '2026-12-08T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 90, unit: 'kg' }],
        },
      ],
    });
    const currentBest = await postWorkout(UPPERCASE_SESSION_DELETE_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const deleteResponse = await request(getServer())
      .delete(`/api/v1/workouts/${currentBest.id.toUpperCase()}`)
      .expect(200);
    const deleteBody = deleteResponse.body as DeleteResponse & { id: string };
    expect(deleteBody.id).toBe(currentBest.id);
    expect(deleteBody.recomputedPersonalRecords.length).toBeGreaterThan(0);
    expect(
      deleteBody.recomputedPersonalRecords.find(
        (record) => record.metricType === 'MAX_WEIGHT',
      ),
    ).toMatchObject({
      status: 'RECOMPUTED',
      newBestValueKg: 90,
    });

    const rebuiltSnapshot = await prismaService.personalRecord.findFirst({
      where: {
        userId: UPPERCASE_SESSION_DELETE_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(rebuiltSnapshot?.sourceSessionId).toBe(secondBest.id);
    expect(rebuiltSnapshot?.bestValue.toFixed(4)).toBe('90.0000');
    expect(rebuiltSnapshot?.isActive).toBe(true);
  });

  it('handles concurrent deletes and concurrent delete plus post without deadlocks', async () => {
    if (!benchPressId || !prismaService) {
      throw new Error('E2E prerequisites were not initialized');
    }

    const concurrentSession = await postWorkout(CONCURRENT_DELETE_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const deleteResults = await Promise.all([
      request(getServer()).delete(`/api/v1/workouts/${concurrentSession.id}`),
      request(getServer()).delete(`/api/v1/workouts/${concurrentSession.id}`),
    ]);
    const statusCodes = deleteResults
      .map((result) => result.status)
      .sort((left, right) => left - right);
    expect(statusCodes).toEqual([200, 404]);

    const mixedBest = await postWorkout(CONCURRENT_MIXED_USER_ID, {
      workoutDate: '2026-12-10T08:00:00.000Z',
      exercises: [
        {
          exerciseId: benchPressId,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    });

    const mixedResults = await Promise.all([
      request(getServer()).delete(`/api/v1/workouts/${mixedBest.id}`),
      request(getServer())
        .post('/api/v1/workouts')
        .send({
          userId: CONCURRENT_MIXED_USER_ID,
          workoutDate: '2026-12-11T08:00:00.000Z',
          exercises: [
            {
              exerciseId: benchPressId,
              sets: [{ reps: 5, weight: 105, unit: 'kg' }],
            },
          ],
        }),
    ]);
    expect(mixedResults[0]?.status).toBe(200);
    expect(mixedResults[1]?.status).toBe(201);

    const mixedSnapshot = await prismaService.personalRecord.findFirst({
      where: {
        userId: CONCURRENT_MIXED_USER_ID,
        exerciseId: benchPressId,
        metricType: 'MAX_WEIGHT',
      },
    });
    expect(mixedSnapshot?.isActive).toBe(true);
    expect(mixedSnapshot?.bestValue.toFixed(4)).toBe('105.0000');
  });

  async function postWorkout(
    userId: string,
    payload: {
      workoutDate: string;
      exercises: Array<{
        exerciseId: string;
        position?: number;
        sets: Array<{ reps: number; weight: number; unit: string }>;
      }>;
    },
  ): Promise<WorkoutResponse> {
    const response = await request(getServer())
      .post('/api/v1/workouts')
      .send({ userId, ...payload })
      .expect(201);

    return response.body as WorkoutResponse;
  }

  async function getJson<T>(path: string): Promise<T> {
    const response = await request(getServer()).get(path).expect(200);
    return response.body as T;
  }

  function getServer(): App {
    if (!app) {
      throw new Error('E2E application was not initialized');
    }

    return app.getHttpServer() as App;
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
