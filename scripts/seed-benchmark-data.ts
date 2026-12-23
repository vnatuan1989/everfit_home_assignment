import { Prisma, PrismaClient } from '@prisma/client';
import Decimal from 'decimal.js';
import {
  BENCHMARK_EPOCH,
  BENCHMARK_EXERCISES_PER_SESSION,
  BENCHMARK_HEAVY_USER_INDEXES,
  BENCHMARK_HEAVY_USER_SESSION_COUNTS,
  BENCHMARK_INSERT_CHUNK_SIZE,
  BENCHMARK_LB_TO_KG_FACTOR,
  BENCHMARK_REGULAR_USER_SESSION_COUNT,
  BENCHMARK_SETS_PER_EXERCISE,
  BENCHMARK_SOFT_DELETE_MODULUS,
  BENCHMARK_TO_DATE_EXCLUSIVE,
  BENCHMARK_USER_COUNT,
  BENCHMARK_USER_IDS,
  buildBenchmarkUuid,
  requireDatabaseUrl,
  truncateToUtcMilliseconds,
} from './benchmark-constants';

type CatalogExercise = {
  id: string;
  name: string;
  exerciseType: string;
};

type GeneratedSet = {
  id: string;
  workoutExerciseId: string;
  workoutSessionId: string;
  setNumber: number;
  reps: number;
  originalWeight: string;
  originalUnit: string;
  weightKg: string;
};

type GeneratedExercise = {
  id: string;
  workoutSessionId: string;
  exerciseId: string;
  exerciseNameSnapshot: string;
  exerciseTypeSnapshot: string;
  position: number;
  sets: GeneratedSet[];
};

type GeneratedSession = {
  id: string;
  userId: string;
  workoutDate: Date;
  createdAt: Date;
  deletedAt: Date | null;
  exercises: GeneratedExercise[];
};

type PersonalRecordRow = {
  id: string;
  userId: string;
  exerciseId: string;
  metricType: string;
  bestValue: string;
  unit: string;
  sourceSessionId: string;
  sourceSetId: string | null;
  achievedAt: Date;
  isActive: boolean;
  invalidatedAt: Date | null;
};

type PersonalRecordHistoryRow = {
  id: string;
  userId: string;
  exerciseId: string;
  metricType: string;
  achievedValue: string;
  unit: string;
  sourceSessionId: string;
  sourceSetId: string | null;
  achievedAt: Date;
  invalidatedAt: Date | null;
};

type MetricCandidate = {
  metricType: string;
  value: Decimal;
  unit: string;
  sourceSetId: string | null;
};

const WEIGHTED_CODES = [
  'BARBELL_BENCH_PRESS',
  'BACK_SQUAT',
  'DEADLIFT',
  'OVERHEAD_PRESS',
  'BARBELL_ROW',
] as const;
const BODYWEIGHT_CODES = ['PUSH_UP', 'PULL_UP', 'DIP'] as const;

async function main(): Promise<void> {
  requireDatabaseUrl(
    'DATABASE_URL is required to seed or clean benchmark data',
  );

  const prisma = new PrismaClient();
  try {
    if (process.argv.includes('--cleanup')) {
      await cleanupBenchmarkRows(prisma);
      await printBenchmarkCounts(prisma);
      return;
    }

    await ensureCatalogSeed(prisma);
    await cleanupBenchmarkRows(prisma);
    await seedBenchmarkRows(prisma);
    await analyzePopulatedTables(prisma);
    await printBenchmarkCounts(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

async function ensureCatalogSeed(prisma: PrismaClient): Promise<void> {
  const exerciseCount = await prisma.exercise.count({
    where: { isActive: true },
  });
  const muscleGroupCount = await prisma.muscleGroup.count({
    where: { isActive: true },
  });

  if (exerciseCount === 0 || muscleGroupCount === 0) {
    throw new Error(
      'Catalog seed is missing. Run npm run db:seed before generating benchmark data.',
    );
  }
}

async function seedBenchmarkRows(prisma: PrismaClient): Promise<void> {
  const catalog = await loadCatalog(prisma);
  const sessions = generateSessions(catalog);
  const personalRecords = buildPersonalRecords(sessions);

  await insertInChunks(sessions, BENCHMARK_INSERT_CHUNK_SIZE, async (chunk) => {
    await prisma.workoutSession.createMany({
      data: chunk.map((session) => ({
        id: session.id,
        userId: session.userId,
        workoutDate: session.workoutDate,
        sourceType: 'MANUAL',
        createdAt: session.createdAt,
        updatedAt: session.createdAt,
        deletedAt: session.deletedAt,
        deletionReason: session.deletedAt ? 'BENCHMARK_SOFT_DELETE' : null,
      })),
    });
  });

  const exercises = sessions.flatMap((session) => session.exercises);
  await insertInChunks(
    exercises,
    BENCHMARK_INSERT_CHUNK_SIZE,
    async (chunk) => {
      await prisma.workoutExercise.createMany({
        data: chunk.map((exercise) => ({
          id: exercise.id,
          workoutSessionId: exercise.workoutSessionId,
          exerciseId: exercise.exerciseId,
          exerciseNameSnapshot: exercise.exerciseNameSnapshot,
          exerciseTypeSnapshot: exercise.exerciseTypeSnapshot,
          position: exercise.position,
        })),
      });
    },
  );

  const sets = exercises.flatMap((exercise) => exercise.sets);
  await insertInChunks(sets, BENCHMARK_INSERT_CHUNK_SIZE, async (chunk) => {
    await prisma.workoutSet.createMany({
      data: chunk.map((set) => ({
        id: set.id,
        workoutExerciseId: set.workoutExerciseId,
        workoutSessionId: set.workoutSessionId,
        setNumber: set.setNumber,
        reps: set.reps,
        originalWeight: set.originalWeight,
        originalUnit: set.originalUnit,
        weightKg: set.weightKg,
      })),
    });
  });

  await insertInChunks(
    personalRecords.snapshots,
    BENCHMARK_INSERT_CHUNK_SIZE,
    async (chunk) => {
      await prisma.personalRecord.createMany({
        data: chunk.map((record) => ({
          id: record.id,
          userId: record.userId,
          exerciseId: record.exerciseId,
          metricType: record.metricType,
          bestValue: record.bestValue,
          unit: record.unit,
          sourceSessionId: record.sourceSessionId,
          sourceSetId: record.sourceSetId,
          achievedAt: record.achievedAt,
          isActive: record.isActive,
          invalidatedAt: record.invalidatedAt,
        })),
      });
    },
  );

  await insertInChunks(
    personalRecords.history,
    BENCHMARK_INSERT_CHUNK_SIZE,
    async (chunk) => {
      await prisma.personalRecordHistory.createMany({
        data: chunk.map((record) => ({
          id: record.id,
          userId: record.userId,
          exerciseId: record.exerciseId,
          metricType: record.metricType,
          achievedValue: record.achievedValue,
          unit: record.unit,
          sourceSessionId: record.sourceSessionId,
          sourceSetId: record.sourceSetId,
          achievedAt: record.achievedAt,
          invalidatedAt: record.invalidatedAt,
          invalidationReason: record.invalidatedAt
            ? 'SOURCE_SESSION_SOFT_DELETED'
            : null,
        })),
      });
    },
  );
}

async function loadCatalog(
  prisma: PrismaClient,
): Promise<Map<string, CatalogExercise>> {
  const exercises = await prisma.exercise.findMany({
    where: {
      isActive: true,
      code: { in: [...WEIGHTED_CODES, ...BODYWEIGHT_CODES] },
    },
    select: {
      id: true,
      code: true,
      name: true,
      exerciseType: true,
    },
  });

  const catalog = new Map<string, CatalogExercise>();
  for (const exercise of exercises) {
    catalog.set(exercise.code, {
      id: exercise.id,
      name: exercise.name,
      exerciseType: exercise.exerciseType,
    });
  }

  for (const code of [...WEIGHTED_CODES, ...BODYWEIGHT_CODES]) {
    if (!catalog.has(code)) {
      throw new Error(`Catalog exercise ${code} is missing`);
    }
  }

  return catalog;
}

function generateSessions(
  catalog: Map<string, CatalogExercise>,
): GeneratedSession[] {
  const sessions: GeneratedSession[] = [];
  let sessionIndex = 0;
  let exerciseIndex = 0;
  let setIndex = 0;

  for (let userIndex = 1; userIndex <= BENCHMARK_USER_COUNT; userIndex += 1) {
    const userId = BENCHMARK_USER_IDS[userIndex - 1];
    if (!userId) {
      throw new Error(`Missing benchmark user id for index ${userIndex}`);
    }

    const sessionCount = resolveSessionCount(userIndex);
    for (
      let userSessionIndex = 0;
      userSessionIndex < sessionCount;
      userSessionIndex += 1
    ) {
      sessionIndex += 1;
      const workoutDate = resolveWorkoutDate(
        userIndex,
        userSessionIndex,
        sessionCount,
      );
      const isDeleted = sessionIndex % BENCHMARK_SOFT_DELETE_MODULUS === 0;
      const sessionId = buildBenchmarkUuid(1, sessionIndex);
      const exercises: GeneratedExercise[] = [];

      for (
        let position = 1;
        position <= BENCHMARK_EXERCISES_PER_SESSION;
        position += 1
      ) {
        exerciseIndex += 1;
        const catalogExercise = pickCatalogExercise(
          catalog,
          sessionIndex,
          position,
        );
        const exerciseId = buildBenchmarkUuid(2, exerciseIndex);
        const sets: GeneratedSet[] = [];

        for (
          let setNumber = 1;
          setNumber <= BENCHMARK_SETS_PER_EXERCISE;
          setNumber += 1
        ) {
          setIndex += 1;
          sets.push(
            buildSet({
              id: buildBenchmarkUuid(3, setIndex),
              workoutExerciseId: exerciseId,
              workoutSessionId: sessionId,
              setNumber,
              exerciseType: catalogExercise.exerciseType,
              sessionIndex,
              position,
            }),
          );
        }

        exercises.push({
          id: exerciseId,
          workoutSessionId: sessionId,
          exerciseId: catalogExercise.id,
          exerciseNameSnapshot: catalogExercise.name,
          exerciseTypeSnapshot: catalogExercise.exerciseType,
          position,
          sets,
        });
      }

      sessions.push({
        id: sessionId,
        userId,
        workoutDate,
        createdAt: workoutDate,
        deletedAt: isDeleted
          ? truncateToUtcMilliseconds(
              new Date(workoutDate.getTime() + 60 * 60 * 1000),
            )
          : null,
        exercises,
      });
    }
  }

  return sessions;
}

function resolveSessionCount(userIndex: number): number {
  const heavyOffset = BENCHMARK_HEAVY_USER_INDEXES.findIndex(
    (heavyIndex) => heavyIndex === userIndex,
  );
  if (heavyOffset >= 0) {
    return BENCHMARK_HEAVY_USER_SESSION_COUNTS[heavyOffset] ?? 1000;
  }

  return BENCHMARK_REGULAR_USER_SESSION_COUNT;
}

function resolveWorkoutDate(
  userIndex: number,
  userSessionIndex: number,
  sessionCount: number,
): Date {
  const rangeMs =
    BENCHMARK_TO_DATE_EXCLUSIVE.getTime() - BENCHMARK_EPOCH.getTime();
  const stepMs = Math.max(1, Math.floor(rangeMs / (sessionCount + 1)));
  return truncateToUtcMilliseconds(
    new Date(
      BENCHMARK_EPOCH.getTime() +
        (userSessionIndex + 1) * stepMs +
        userIndex * 1000,
    ),
  );
}

function pickCatalogExercise(
  catalog: Map<string, CatalogExercise>,
  sessionIndex: number,
  position: number,
): CatalogExercise {
  const useBodyweight = (sessionIndex + position) % 5 === 0;
  const codes = useBodyweight ? BODYWEIGHT_CODES : WEIGHTED_CODES;
  const selector = sessionIndex * BENCHMARK_EXERCISES_PER_SESSION + position;
  const code = codes[selector % codes.length];
  const exercise = code ? catalog.get(code) : undefined;
  if (!exercise) {
    throw new Error('Failed to resolve a catalog exercise for benchmark seed');
  }

  return exercise;
}

function buildSet(input: {
  id: string;
  workoutExerciseId: string;
  workoutSessionId: string;
  setNumber: number;
  exerciseType: string;
  sessionIndex: number;
  position: number;
}): GeneratedSet {
  const reps = 5 + ((input.sessionIndex + input.setNumber) % 6);
  if (input.exerciseType === 'BODYWEIGHT') {
    return {
      id: input.id,
      workoutExerciseId: input.workoutExerciseId,
      workoutSessionId: input.workoutSessionId,
      setNumber: input.setNumber,
      reps: 8 + ((input.sessionIndex + input.setNumber) % 12),
      originalWeight: '0.0000',
      originalUnit: 'kg',
      weightKg: '0.0000',
    };
  }

  const usePounds =
    (input.sessionIndex + input.position + input.setNumber) % 2 === 0;
  const baseKg = new Decimal(60 + ((input.sessionIndex + input.position) % 40));
  if (usePounds) {
    const pounds = baseKg
      .div(BENCHMARK_LB_TO_KG_FACTOR)
      .toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    const weightKg = pounds
      .times(BENCHMARK_LB_TO_KG_FACTOR)
      .toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    return {
      id: input.id,
      workoutExerciseId: input.workoutExerciseId,
      workoutSessionId: input.workoutSessionId,
      setNumber: input.setNumber,
      reps,
      originalWeight: pounds.toFixed(4),
      originalUnit: 'lb',
      weightKg: weightKg.toFixed(4),
    };
  }

  return {
    id: input.id,
    workoutExerciseId: input.workoutExerciseId,
    workoutSessionId: input.workoutSessionId,
    setNumber: input.setNumber,
    reps,
    originalWeight: baseKg.toFixed(4),
    originalUnit: 'kg',
    weightKg: baseKg.toFixed(4),
  };
}

function buildPersonalRecords(sessions: GeneratedSession[]): {
  snapshots: PersonalRecordRow[];
  history: PersonalRecordHistoryRow[];
} {
  const snapshots: PersonalRecordRow[] = [];
  const history: PersonalRecordHistoryRow[] = [];
  let snapshotIndex = 0;
  let historyIndex = 0;

  const sessionsByUser = new Map<string, GeneratedSession[]>();
  for (const session of sessions) {
    const current = sessionsByUser.get(session.userId) ?? [];
    current.push(session);
    sessionsByUser.set(session.userId, current);
  }

  for (const [userId, userSessions] of sessionsByUser) {
    const orderedSessions = [...userSessions].sort(
      (left, right) => left.workoutDate.getTime() - right.workoutDate.getTime(),
    );
    const activeBest = new Map<string, PersonalRecordRow>();

    for (const session of orderedSessions) {
      const candidates = collectSessionCandidates(session);
      for (const candidate of candidates) {
        const key = `${candidate.exerciseId}:${candidate.metricType}`;
        const current = activeBest.get(key);
        const isBetter =
          !current || new Decimal(candidate.value).gt(current.bestValue);
        if (!isBetter) {
          continue;
        }

        historyIndex += 1;
        history.push({
          id: buildBenchmarkUuid(5, historyIndex),
          userId,
          exerciseId: candidate.exerciseId,
          metricType: candidate.metricType,
          achievedValue: candidate.value.toFixed(4),
          unit: candidate.unit,
          sourceSessionId: session.id,
          sourceSetId: candidate.sourceSetId,
          achievedAt: session.workoutDate,
          invalidatedAt: session.deletedAt,
        });

        if (session.deletedAt) {
          continue;
        }

        if (!current) {
          snapshotIndex += 1;
        }

        activeBest.set(key, {
          id: current?.id ?? buildBenchmarkUuid(4, snapshotIndex),
          userId,
          exerciseId: candidate.exerciseId,
          metricType: candidate.metricType,
          bestValue: candidate.value.toFixed(4),
          unit: candidate.unit,
          sourceSessionId: session.id,
          sourceSetId: candidate.sourceSetId,
          achievedAt: session.workoutDate,
          isActive: true,
          invalidatedAt: null,
        });
      }
    }

    snapshots.push(...activeBest.values());
  }

  return { snapshots, history };
}

function collectSessionCandidates(
  session: GeneratedSession,
): Array<MetricCandidate & { exerciseId: string }> {
  const byExercise = new Map<string, GeneratedExercise[]>();
  for (const exercise of session.exercises) {
    const current = byExercise.get(exercise.exerciseId) ?? [];
    current.push(exercise);
    byExercise.set(exercise.exerciseId, current);
  }

  const candidates: Array<MetricCandidate & { exerciseId: string }> = [];
  for (const [exerciseId, exercises] of byExercise) {
    const exerciseType = exercises[0]?.exerciseTypeSnapshot;
    const sets = exercises.flatMap((exercise) => exercise.sets);
    if (!exerciseType || sets.length === 0) {
      continue;
    }

    if (exerciseType === 'WEIGHTED') {
      candidates.push(...buildWeightedCandidates(exerciseId, sets));
      continue;
    }

    candidates.push(...buildBodyweightCandidates(exerciseId, sets));
  }

  return candidates;
}

function buildWeightedCandidates(
  exerciseId: string,
  sets: GeneratedSet[],
): Array<MetricCandidate & { exerciseId: string }> {
  let maxWeight = new Decimal(0);
  let maxWeightSetId: string | null = null;
  let maxVolume = new Decimal(0);
  let maxVolumeSetId: string | null = null;
  let maxOneRm = new Decimal(0);
  let maxOneRmSetId: string | null = null;

  for (const set of sets) {
    const weightKg = new Decimal(set.weightKg);
    const volume = weightKg.times(set.reps);
    const oneRm = weightKg.times(
      new Decimal(1).plus(new Decimal(set.reps).div(30)),
    );
    if (weightKg.gt(maxWeight)) {
      maxWeight = weightKg;
      maxWeightSetId = set.id;
    }
    if (volume.gt(maxVolume)) {
      maxVolume = volume;
      maxVolumeSetId = set.id;
    }
    if (oneRm.gt(maxOneRm)) {
      maxOneRm = oneRm;
      maxOneRmSetId = set.id;
    }
  }

  return [
    {
      exerciseId,
      metricType: 'MAX_WEIGHT',
      value: maxWeight,
      unit: 'KG',
      sourceSetId: maxWeightSetId,
    },
    {
      exerciseId,
      metricType: 'MAX_SET_VOLUME',
      value: maxVolume.toDecimalPlaces(4, Decimal.ROUND_HALF_UP),
      unit: 'KG_REPS',
      sourceSetId: maxVolumeSetId,
    },
    {
      exerciseId,
      metricType: 'ESTIMATED_1RM',
      value: maxOneRm.toDecimalPlaces(4, Decimal.ROUND_HALF_UP),
      unit: 'KG',
      sourceSetId: maxOneRmSetId,
    },
  ];
}

function buildBodyweightCandidates(
  exerciseId: string,
  sets: GeneratedSet[],
): Array<MetricCandidate & { exerciseId: string }> {
  let maxReps = 0;
  let maxRepsSetId: string | null = null;
  let sessionReps = 0;

  for (const set of sets) {
    sessionReps += set.reps;
    if (set.reps > maxReps) {
      maxReps = set.reps;
      maxRepsSetId = set.id;
    }
  }

  return [
    {
      exerciseId,
      metricType: 'MAX_REPS',
      value: new Decimal(maxReps),
      unit: 'REPS',
      sourceSetId: maxRepsSetId,
    },
    {
      exerciseId,
      metricType: 'MAX_SESSION_REPS',
      value: new Decimal(sessionReps),
      unit: 'REPS',
      sourceSetId: null,
    },
  ];
}

async function cleanupBenchmarkRows(prisma: PrismaClient): Promise<void> {
  const benchmarkSessionFilter = {
    workoutSession: { userId: { in: BENCHMARK_USER_IDS } },
  };

  await prisma.workoutAnomaly.deleteMany({
    where: benchmarkSessionFilter,
  });
  await prisma.personalRecordHistory.deleteMany({
    where: { userId: { in: BENCHMARK_USER_IDS } },
  });
  await prisma.personalRecord.deleteMany({
    where: { userId: { in: BENCHMARK_USER_IDS } },
  });
  await prisma.idempotencyKey.deleteMany({
    where: { userId: { in: BENCHMARK_USER_IDS } },
  });
  await prisma.workoutSet.deleteMany({
    where: benchmarkSessionFilter,
  });
  await prisma.workoutExercise.deleteMany({
    where: benchmarkSessionFilter,
  });
  await prisma.workoutSession.deleteMany({
    where: { userId: { in: BENCHMARK_USER_IDS } },
  });
}

async function analyzePopulatedTables(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`ANALYZE muscle_groups`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE exercises`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE exercise_muscle_groups`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE workout_sessions`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE workout_exercises`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE workout_sets`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE personal_records`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE personal_record_history`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE workout_anomalies`);
  await prisma.$executeRaw(Prisma.sql`ANALYZE idempotency_keys`);
}

async function printBenchmarkCounts(prisma: PrismaClient): Promise<void> {
  const sessions = await prisma.workoutSession.count({
    where: { userId: { in: BENCHMARK_USER_IDS } },
  });
  const exercises = await prisma.workoutExercise.count({
    where: { workoutSession: { userId: { in: BENCHMARK_USER_IDS } } },
  });
  const sets = await prisma.workoutSet.count({
    where: {
      workoutSession: { userId: { in: BENCHMARK_USER_IDS } },
    },
  });
  const personalRecords = await prisma.personalRecord.count({
    where: { userId: { in: BENCHMARK_USER_IDS } },
  });
  const personalRecordHistory = await prisma.personalRecordHistory.count({
    where: { userId: { in: BENCHMARK_USER_IDS } },
  });
  const deletedSessions = await prisma.workoutSession.count({
    where: {
      userId: { in: BENCHMARK_USER_IDS },
      deletedAt: { not: null },
    },
  });

  console.log(
    JSON.stringify(
      {
        workout_sessions: sessions,
        workout_exercises: exercises,
        workout_sets: sets,
        personal_records: personalRecords,
        personal_record_history: personalRecordHistory,
        soft_deleted_sessions: deletedSessions,
      },
      null,
      2,
    ),
  );
}

async function insertInChunks<T>(
  rows: T[],
  chunkSize: number,
  insertChunk: (chunk: T[]) => Promise<void>,
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    await insertChunk(rows.slice(offset, offset + chunkSize));
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unknown seed error';
  console.error(message);
  process.exitCode = 1;
});
