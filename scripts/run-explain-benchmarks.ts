import { Prisma, PrismaClient } from '@prisma/client';
import {
  BENCHMARK_COMPARE_FROM_DATE,
  BENCHMARK_COMPARE_TO_DATE_EXCLUSIVE,
  BENCHMARK_FROM_DATE,
  BENCHMARK_HEAVY_USER_ID,
  BENCHMARK_HIGH_FREQUENCY_WINDOW_MS,
  BENCHMARK_HISTORY_PAGE_SIZE,
  BENCHMARK_LIKE_PATTERN,
  BENCHMARK_MUSCLE_GROUP_CODE,
  BENCHMARK_PR_HISTORY_LIMIT,
  BENCHMARK_TO_DATE_EXCLUSIVE,
  BENCHMARK_USER_IDS,
  requireDatabaseUrl,
} from './benchmark-constants';

type ExplainRow = {
  'QUERY PLAN': string;
};

type TableCountRow = {
  tableName: string;
  rowCount: number;
};

type BenchmarkQuery = {
  id: string;
  title: string;
  sql: Prisma.Sql;
};

async function main(): Promise<void> {
  requireDatabaseUrl('DATABASE_URL is required to run EXPLAIN benchmarks');

  if (!BENCHMARK_HEAVY_USER_ID) {
    throw new Error('Heavy benchmark user id is not configured');
  }

  const prisma = new PrismaClient();
  try {
    const setCount = await prisma.workoutSet.count({
      where: {
        workoutSession: { userId: { in: BENCHMARK_USER_IDS } },
      },
    });
    if (setCount < 50000) {
      throw new Error(
        `Benchmark dataset is too small (${setCount} workout_sets). Run npm run bench:seed first.`,
      );
    }

    await prisma.$executeRaw(Prisma.sql`ANALYZE workout_sessions`);
    await prisma.$executeRaw(Prisma.sql`ANALYZE workout_exercises`);
    await prisma.$executeRaw(Prisma.sql`ANALYZE workout_sets`);
    await prisma.$executeRaw(Prisma.sql`ANALYZE personal_records`);
    await prisma.$executeRaw(Prisma.sql`ANALYZE personal_record_history`);

    const versionRows = await prisma.$queryRaw<Array<{ version: string }>>`
      SELECT version() AS version
    `;
    const tableCounts = await loadTableCounts(prisma);
    const catalog = await loadBenchmarkCatalog(prisma);
    const pageOne = await loadHistoryPage(prisma, catalog.heavyUserId, null);
    const lastPageOne = pageOne[pageOne.length - 1];
    const deepCursor = lastPageOne
      ? {
          workoutDate: lastPageOne.workoutDate,
          id: lastPageOne.id,
        }
      : null;
    const pageSessionIds = pageOne
      .slice(0, BENCHMARK_HISTORY_PAGE_SIZE)
      .map((row) => row.id);

    console.log('# EXPLAIN (ANALYZE, BUFFERS) benchmark output');
    console.log(`PostgreSQL: ${versionRows[0]?.version ?? 'unknown'}`);
    console.log(`Heavy user: ${catalog.heavyUserId}`);
    console.log(`Bench exercise: ${catalog.benchExerciseId}`);
    console.log('## Table counts');
    for (const tableCount of tableCounts) {
      console.log(`- ${tableCount.tableName}: ${tableCount.rowCount}`);
    }

    const queries = buildBenchmarkQueries({
      heavyUserId: catalog.heavyUserId,
      benchExerciseId: catalog.benchExerciseId,
      excludeSessionId: catalog.excludeSessionId,
      pageSessionIds,
      deepCursor,
    });

    for (const query of queries) {
      const planRows = await prisma.$queryRaw<ExplainRow[]>(query.sql);
      console.log(`## ${query.id} — ${query.title}`);
      for (const planRow of planRows) {
        console.log(planRow['QUERY PLAN']);
      }
      console.log('');
    }
  } finally {
    await prisma.$disconnect();
  }
}

async function loadTableCounts(prisma: PrismaClient): Promise<TableCountRow[]> {
  const [
    workoutSessions,
    workoutExercises,
    workoutSets,
    personalRecords,
    personalRecordHistory,
  ] = await Promise.all([
    prisma.workoutSession.count({
      where: { userId: { in: BENCHMARK_USER_IDS } },
    }),
    prisma.workoutExercise.count({
      where: { workoutSession: { userId: { in: BENCHMARK_USER_IDS } } },
    }),
    prisma.workoutSet.count({
      where: { workoutSession: { userId: { in: BENCHMARK_USER_IDS } } },
    }),
    prisma.personalRecord.count({
      where: { userId: { in: BENCHMARK_USER_IDS } },
    }),
    prisma.personalRecordHistory.count({
      where: { userId: { in: BENCHMARK_USER_IDS } },
    }),
  ]);

  return [
    { tableName: 'workout_sessions', rowCount: workoutSessions },
    { tableName: 'workout_exercises', rowCount: workoutExercises },
    { tableName: 'workout_sets', rowCount: workoutSets },
    { tableName: 'personal_records', rowCount: personalRecords },
    { tableName: 'personal_record_history', rowCount: personalRecordHistory },
  ];
}

async function loadBenchmarkCatalog(prisma: PrismaClient): Promise<{
  heavyUserId: string;
  benchExerciseId: string;
  excludeSessionId: string;
}> {
  const benchPress = await prisma.exercise.findUnique({
    where: { code: 'BARBELL_BENCH_PRESS' },
    select: { id: true },
  });
  if (!benchPress) {
    throw new Error('BARBELL_BENCH_PRESS is missing from the catalog');
  }

  const latestSession = await prisma.workoutSession.findFirst({
    where: {
      userId: BENCHMARK_HEAVY_USER_ID,
      deletedAt: null,
    },
    orderBy: [{ workoutDate: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  if (!latestSession) {
    throw new Error('Heavy benchmark user has no active sessions');
  }

  return {
    heavyUserId: BENCHMARK_HEAVY_USER_ID,
    benchExerciseId: benchPress.id,
    excludeSessionId: latestSession.id,
  };
}

async function loadHistoryPage(
  prisma: PrismaClient,
  userId: string,
  cursor: { workoutDate: Date; id: string } | null,
): Promise<Array<{ id: string; workoutDate: Date }>> {
  const cursorSql = cursor
    ? Prisma.sql`AND (
        ws.workout_date < ${cursor.workoutDate}
        OR (
          ws.workout_date = ${cursor.workoutDate}
          AND ws.id < ${cursor.id}::uuid
        )
      )`
    : Prisma.empty;

  return prisma.$queryRaw<Array<{ id: string; workoutDate: Date }>>`
    SELECT
      ws.id AS id,
      ws.workout_date AS "workoutDate"
    FROM workout_sessions ws
    WHERE ws.user_id = ${userId}::uuid
      AND ws.deleted_at IS NULL
      AND ws.workout_date >= ${BENCHMARK_FROM_DATE}
      AND ws.workout_date < ${BENCHMARK_TO_DATE_EXCLUSIVE}
      ${cursorSql}
      AND EXISTS (
        SELECT 1
        FROM workout_exercises we
        WHERE we.workout_session_id = ws.id
          AND we.exercise_name_snapshot ILIKE ${BENCHMARK_LIKE_PATTERN} ESCAPE '\\'
      )
    ORDER BY ws.workout_date DESC, ws.id DESC
    LIMIT ${BENCHMARK_HISTORY_PAGE_SIZE + 1}
  `;
}

function buildBenchmarkQueries(input: {
  heavyUserId: string;
  benchExerciseId: string;
  excludeSessionId: string;
  pageSessionIds: string[];
  deepCursor: { workoutDate: Date; id: string } | null;
}): BenchmarkQuery[] {
  const sessionIdSql =
    input.pageSessionIds.length > 0
      ? Prisma.join(
          input.pageSessionIds.map(
            (sessionId) => Prisma.sql`${sessionId}::uuid`,
          ),
        )
      : Prisma.sql`NULL`;
  const deepCursorSql = input.deepCursor
    ? Prisma.sql`AND (
        ws.workout_date < ${input.deepCursor.workoutDate}
        OR (
          ws.workout_date = ${input.deepCursor.workoutDate}
          AND ws.id < ${input.deepCursor.id}::uuid
        )
      )`
    : Prisma.empty;

  return [
    {
      id: 'Q1a',
      title:
        'Workout history exerciseName ILIKE + UTC date range + cursor page 1',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          ws.id AS id,
          ws.workout_date AS "workoutDate",
          ws.source_type AS "sourceType"
        FROM workout_sessions ws
        WHERE ws.user_id = ${input.heavyUserId}::uuid
          AND ws.deleted_at IS NULL
          AND ws.workout_date >= ${BENCHMARK_FROM_DATE}
          AND ws.workout_date < ${BENCHMARK_TO_DATE_EXCLUSIVE}
          AND EXISTS (
            SELECT 1
            FROM workout_exercises we
            WHERE we.workout_session_id = ws.id
              AND we.exercise_name_snapshot ILIKE ${BENCHMARK_LIKE_PATTERN} ESCAPE '\\'
          )
        ORDER BY ws.workout_date DESC, ws.id DESC
        LIMIT ${BENCHMARK_HISTORY_PAGE_SIZE + 1}
      `,
    },
    {
      id: 'Q1b',
      title: 'Workout history exerciseName ILIKE deep cursor page',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          ws.id AS id,
          ws.workout_date AS "workoutDate",
          ws.source_type AS "sourceType"
        FROM workout_sessions ws
        WHERE ws.user_id = ${input.heavyUserId}::uuid
          AND ws.deleted_at IS NULL
          AND ws.workout_date >= ${BENCHMARK_FROM_DATE}
          AND ws.workout_date < ${BENCHMARK_TO_DATE_EXCLUSIVE}
          ${deepCursorSql}
          AND EXISTS (
            SELECT 1
            FROM workout_exercises we
            WHERE we.workout_session_id = ws.id
              AND we.exercise_name_snapshot ILIKE ${BENCHMARK_LIKE_PATTERN} ESCAPE '\\'
          )
        ORDER BY ws.workout_date DESC, ws.id DESC
        LIMIT ${BENCHMARK_HISTORY_PAGE_SIZE + 1}
      `,
    },
    {
      id: 'Q2',
      title: 'Workout history muscleGroup filter + date range',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          ws.id AS id,
          ws.workout_date AS "workoutDate",
          ws.source_type AS "sourceType"
        FROM workout_sessions ws
        WHERE ws.user_id = ${input.heavyUserId}::uuid
          AND ws.deleted_at IS NULL
          AND ws.workout_date >= ${BENCHMARK_FROM_DATE}
          AND ws.workout_date < ${BENCHMARK_TO_DATE_EXCLUSIVE}
          AND EXISTS (
            SELECT 1
            FROM workout_exercises we
            INNER JOIN exercise_muscle_groups emg
              ON emg.exercise_id = we.exercise_id
            INNER JOIN muscle_groups mg
              ON mg.id = emg.muscle_group_id
            WHERE we.workout_session_id = ws.id
              AND mg.is_active = TRUE
              AND LOWER(mg.code) = LOWER(${BENCHMARK_MUSCLE_GROUP_CODE})
          )
        ORDER BY ws.workout_date DESC, ws.id DESC
        LIMIT ${BENCHMARK_HISTORY_PAGE_SIZE + 1}
      `,
    },
    {
      id: 'Q3a',
      title: 'batchLoadChildren workout_exercises with workout_sessions filter',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          we.id,
          we.workout_session_id,
          we.exercise_id,
          we.exercise_name_snapshot,
          we.exercise_type_snapshot,
          we.position
        FROM workout_exercises we
        INNER JOIN workout_sessions ws
          ON ws.id = we.workout_session_id
        WHERE we.workout_session_id IN (${sessionIdSql})
          AND ws.user_id = ${input.heavyUserId}::uuid
          AND ws.deleted_at IS NULL
        ORDER BY we.workout_session_id ASC, we.position ASC
      `,
    },
    {
      id: 'Q3b',
      title: 'batchLoadChildren workout_sets with workout_sessions filter',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          ws.workout_exercise_id,
          ws.workout_session_id,
          ws.set_number,
          ws.reps,
          ws.original_weight,
          ws.original_unit,
          ws.weight_kg
        FROM workout_sets ws
        INNER JOIN workout_sessions sess
          ON sess.id = ws.workout_session_id
        WHERE ws.workout_session_id IN (${sessionIdSql})
          AND sess.user_id = ${input.heavyUserId}::uuid
          AND sess.deleted_at IS NULL
        ORDER BY ws.workout_exercise_id ASC, ws.set_number ASC
      `,
    },
    {
      id: 'Q4a',
      title: 'PR snapshot read by user_id and is_active',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          pr.id,
          pr.exercise_id,
          pr.metric_type,
          pr.best_value,
          pr.unit,
          pr.achieved_at
        FROM personal_records pr
        WHERE pr.user_id = ${input.heavyUserId}::uuid
          AND pr.is_active = TRUE
        ORDER BY pr.exercise_id ASC, pr.metric_type ASC
      `,
    },
    {
      id: 'Q4b',
      title: 'PR snapshot read by user_id, exercise_id, and is_active',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          pr.id,
          pr.exercise_id,
          pr.metric_type,
          pr.best_value,
          pr.unit,
          pr.achieved_at
        FROM personal_records pr
        WHERE pr.user_id = ${input.heavyUserId}::uuid
          AND pr.exercise_id = ${input.benchExerciseId}::uuid
          AND pr.is_active = TRUE
        ORDER BY pr.exercise_id ASC, pr.metric_type ASC
      `,
    },
    {
      id: 'Q5',
      title: 'PR progression history for user and exercise',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          prh.id,
          prh.metric_type,
          prh.achieved_value,
          prh.unit,
          prh.achieved_at
        FROM personal_record_history prh
        WHERE prh.user_id = ${input.heavyUserId}::uuid
          AND prh.exercise_id = ${input.benchExerciseId}::uuid
          AND prh.invalidated_at IS NULL
        ORDER BY prh.achieved_at DESC, prh.id DESC
        LIMIT ${BENCHMARK_PR_HISTORY_LIMIT}
      `,
    },
    {
      id: 'Q6a',
      title: 'Period-best compare active sessions over a 30-day window',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          ws.id,
          ws.workout_date
        FROM workout_sessions ws
        WHERE ws.user_id = ${input.heavyUserId}::uuid
          AND ws.deleted_at IS NULL
          AND ws.workout_date >= ${BENCHMARK_COMPARE_FROM_DATE}
          AND ws.workout_date < ${BENCHMARK_COMPARE_TO_DATE_EXCLUSIVE}
          AND EXISTS (
            SELECT 1
            FROM workout_exercises we
            WHERE we.workout_session_id = ws.id
              AND we.exercise_id = ${input.benchExerciseId}::uuid
          )
        ORDER BY ws.workout_date ASC, ws.id ASC
      `,
    },
    {
      id: 'Q6b',
      title: 'Soft-delete rebuild full-history active session scan',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          ws.id,
          ws.workout_date
        FROM workout_sessions ws
        WHERE ws.user_id = ${input.heavyUserId}::uuid
          AND ws.deleted_at IS NULL
          AND EXISTS (
            SELECT 1
            FROM workout_exercises we
            WHERE we.workout_session_id = ws.id
              AND we.exercise_id = ${input.benchExerciseId}::uuid
          )
        ORDER BY ws.workout_date ASC, ws.id ASC
      `,
    },
    {
      id: 'Q7',
      title: 'Anomaly baseline MAX(weight_kg) pushdown',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT
          we.exercise_id AS "exerciseId",
          MAX(ws.weight_kg) AS "maxWeightKg"
        FROM workout_sets ws
        JOIN workout_exercises we
          ON we.id = ws.workout_exercise_id
         AND we.workout_session_id = ws.workout_session_id
        JOIN workout_sessions s
          ON s.id = ws.workout_session_id
        WHERE s.user_id = ${input.heavyUserId}::uuid
          AND s.deleted_at IS NULL
          AND s.id <> ${input.excludeSessionId}::uuid
          AND we.exercise_id IN (${input.benchExerciseId}::uuid)
        GROUP BY we.exercise_id
      `,
    },
    {
      id: 'Q8',
      title: 'Anomaly high-frequency COUNT(*) window on created_at',
      sql: Prisma.sql`
        EXPLAIN (ANALYZE, BUFFERS)
        SELECT COUNT(*)::int AS "count"
        FROM workout_sessions
        WHERE user_id = ${input.heavyUserId}::uuid
          AND deleted_at IS NULL
          AND created_at >= NOW() - (${BENCHMARK_HIGH_FREQUENCY_WINDOW_MS}::double precision * INTERVAL '1 millisecond')
      `,
    },
  ];
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : 'Unknown benchmark error';
  console.error(message);
  process.exitCode = 1;
});
