import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { PersonalRecordCandidate } from './personal-records.types';

type TransactionClient = Prisma.TransactionClient;
type DatabaseClient = PrismaService | TransactionClient;

type UpsertedPersonalRecordRow = {
  exerciseId: string;
  metricType: string;
  bestValue: Prisma.Decimal;
  unit: string;
  achievedAt: Date;
};

@Injectable()
export class PersonalRecordsRepository {
  constructor(private readonly prismaService: PrismaService) {}

  async upsertIfBetter(
    tx: TransactionClient,
    userId: string,
    candidate: PersonalRecordCandidate,
  ): Promise<UpsertedPersonalRecordRow | null> {
    const sourceSetSql = candidate.sourceSetId
      ? Prisma.sql`${candidate.sourceSetId}::uuid`
      : Prisma.sql`NULL`;

    const rows = await tx.$queryRaw<UpsertedPersonalRecordRow[]>`
      INSERT INTO personal_records (
        id,
        user_id,
        exercise_id,
        metric_type,
        best_value,
        unit,
        source_session_id,
        source_set_id,
        achieved_at,
        is_active,
        invalidated_at,
        invalidation_reason,
        updated_at
      )
      VALUES (
        gen_random_uuid(),
        ${userId}::uuid,
        ${candidate.exerciseId}::uuid,
        ${candidate.metricType},
        ${candidate.value}::numeric,
        ${candidate.unit},
        ${candidate.sourceSessionId}::uuid,
        ${sourceSetSql},
        ${candidate.achievedAt},
        TRUE,
        NULL,
        NULL,
        NOW()
      )
      ON CONFLICT (user_id, exercise_id, metric_type) DO UPDATE SET
        best_value = EXCLUDED.best_value,
        unit = EXCLUDED.unit,
        source_session_id = EXCLUDED.source_session_id,
        source_set_id = EXCLUDED.source_set_id,
        achieved_at = EXCLUDED.achieved_at,
        is_active = TRUE,
        invalidated_at = NULL,
        invalidation_reason = NULL,
        updated_at = NOW()
      WHERE
        personal_records.user_id = ${userId}::uuid
        AND personal_records.exercise_id = ${candidate.exerciseId}::uuid
        AND (
          personal_records.is_active = FALSE
          OR EXCLUDED.best_value > personal_records.best_value
          OR (
            EXCLUDED.best_value = personal_records.best_value
            AND EXCLUDED.achieved_at < personal_records.achieved_at
          )
          OR (
            EXCLUDED.best_value = personal_records.best_value
            AND EXCLUDED.achieved_at = personal_records.achieved_at
            AND COALESCE(EXCLUDED.source_set_id, EXCLUDED.source_session_id)
              < COALESCE(
                personal_records.source_set_id,
                personal_records.source_session_id
              )
          )
        )
      RETURNING
        exercise_id AS "exerciseId",
        metric_type AS "metricType",
        best_value AS "bestValue",
        unit AS unit,
        achieved_at AS "achievedAt"
    `;

    return rows[0] ?? null;
  }

  async insertHistory(
    tx: TransactionClient,
    userId: string,
    candidate: PersonalRecordCandidate,
  ): Promise<void> {
    await tx.personalRecordHistory.create({
      data: {
        userId,
        exerciseId: candidate.exerciseId,
        metricType: candidate.metricType,
        achievedValue: candidate.value,
        unit: candidate.unit,
        sourceSessionId: candidate.sourceSessionId,
        sourceSetId: candidate.sourceSetId,
        achievedAt: candidate.achievedAt,
      },
    });
  }

  async findActiveSnapshots(params: { userId: string; exerciseId?: string }) {
    return this.prismaService.personalRecord.findMany({
      where: {
        userId: params.userId,
        isActive: true,
        ...(params.exerciseId ? { exerciseId: params.exerciseId } : {}),
      },
      include: {
        exercise: true,
      },
      orderBy: [{ exerciseId: 'asc' }, { metricType: 'asc' }],
    });
  }

  async findHistory(params: {
    userId: string;
    exerciseId: string;
    metricType?: string;
    includeInvalidated: boolean;
    take: number;
  }) {
    return this.prismaService.personalRecordHistory.findMany({
      where: {
        userId: params.userId,
        exerciseId: params.exerciseId,
        ...(params.metricType ? { metricType: params.metricType } : {}),
        ...(params.includeInvalidated ? {} : { invalidatedAt: null }),
      },
      orderBy: [{ achievedAt: 'desc' }, { id: 'desc' }],
      take: params.take,
    });
  }

  async findExerciseById(exerciseId: string) {
    return this.prismaService.exercise.findUnique({
      where: { id: exerciseId },
    });
  }

  async findActiveSessionsForExercise(
    params: {
      userId: string;
      exerciseId: string;
      fromDate?: ParsedSessionDateBound;
      toDate?: ParsedSessionDateBound;
    },
    db: DatabaseClient = this.prismaService,
  ) {
    return db.workoutSession.findMany({
      where: {
        userId: params.userId,
        deletedAt: null,
        workoutExercises: {
          some: { exerciseId: params.exerciseId },
        },
        ...(params.fromDate || params.toDate
          ? {
              workoutDate: {
                ...(params.fromDate
                  ? { gte: params.fromDate.queryInstant }
                  : {}),
                ...(params.toDate
                  ? params.toDate.isDateOnly
                    ? { lt: params.toDate.queryInstant }
                    : { lte: params.toDate.queryInstant }
                  : {}),
              },
            }
          : {}),
      },
      include: {
        workoutExercises: {
          where: { exerciseId: params.exerciseId },
          include: { workoutSets: true },
        },
      },
      orderBy: [{ workoutDate: 'asc' }, { id: 'asc' }],
    });
  }

  async findSessionForSoftDelete(
    tx: TransactionClient,
    sessionId: string,
  ): Promise<LockedWorkoutSessionRow | null> {
    return tx.workoutSession.findUnique({
      where: { id: sessionId.toLowerCase() },
      select: {
        id: true,
        userId: true,
        deletedAt: true,
      },
    });
  }

  async lockSessionForNoKeyUpdate(
    tx: TransactionClient,
    sessionId: string,
  ): Promise<LockedWorkoutSessionRow | null> {
    const rows = await tx.$queryRaw<LockedWorkoutSessionRow[]>`
      SELECT
        id,
        user_id AS "userId",
        deleted_at AS "deletedAt"
      FROM workout_sessions
      WHERE id = ${sessionId.toLowerCase()}::uuid
      FOR NO KEY UPDATE
    `;

    return rows[0] ?? null;
  }

  async findSessionExerciseIds(
    tx: TransactionClient,
    sessionId: string,
  ): Promise<string[]> {
    const exercises = await tx.workoutExercise.findMany({
      where: { workoutSessionId: sessionId },
      select: { exerciseId: true },
    });

    return [
      ...new Set(exercises.map((exercise) => exercise.exerciseId)),
    ].sort();
  }

  async lockPersonalRecordsForUpdate(
    tx: TransactionClient,
    userId: string,
    exerciseIds: string[],
  ): Promise<LockedPersonalRecordRow[]> {
    if (exerciseIds.length === 0) {
      return [];
    }

    const exerciseIdSql = Prisma.join(
      exerciseIds.map((exerciseId) => Prisma.sql`${exerciseId}::uuid`),
    );

    return tx.$queryRaw<LockedPersonalRecordRow[]>`
      SELECT
        id,
        exercise_id AS "exerciseId",
        metric_type AS "metricType",
        source_session_id AS "sourceSessionId",
        is_active AS "isActive"
      FROM personal_records
      WHERE user_id = ${userId}::uuid
        AND exercise_id IN (${exerciseIdSql})
      ORDER BY exercise_id ASC, metric_type ASC
      FOR UPDATE
    `;
  }

  async invalidateHistoryForSession(
    tx: TransactionClient,
    userId: string,
    sessionId: string,
    invalidatedAt: Date,
    invalidationReason: string,
  ): Promise<void> {
    await tx.personalRecordHistory.updateMany({
      where: {
        userId,
        sourceSessionId: sessionId,
        invalidatedAt: null,
      },
      data: {
        invalidatedAt,
        invalidationReason,
      },
    });
  }

  async replaceSnapshot(
    tx: TransactionClient,
    userId: string,
    candidate: PersonalRecordCandidate,
  ): Promise<void> {
    await tx.personalRecord.update({
      where: {
        userId_exerciseId_metricType: {
          userId,
          exerciseId: candidate.exerciseId,
          metricType: candidate.metricType,
        },
      },
      data: {
        bestValue: candidate.value,
        unit: candidate.unit,
        sourceSessionId: candidate.sourceSessionId,
        sourceSetId: candidate.sourceSetId,
        achievedAt: candidate.achievedAt,
        isActive: true,
        invalidatedAt: null,
        invalidationReason: null,
        updatedAt: new Date(),
      },
    });
  }

  async softDeleteSession(
    tx: TransactionClient,
    sessionId: string,
    deletedAt: Date,
    deletedBy: string | null,
    deletionReason: string | null,
  ): Promise<void> {
    await tx.workoutSession.update({
      where: { id: sessionId },
      data: {
        deletedAt,
        deletedBy,
        deletionReason,
        updatedAt: deletedAt,
      },
    });
  }

  async invalidateSnapshot(
    tx: TransactionClient,
    userId: string,
    exerciseId: string,
    metricType: string,
    invalidatedAt: Date,
    invalidationReason: string,
  ): Promise<void> {
    await tx.personalRecord.update({
      where: {
        userId_exerciseId_metricType: {
          userId,
          exerciseId,
          metricType,
        },
      },
      data: {
        isActive: false,
        invalidatedAt,
        invalidationReason,
        updatedAt: invalidatedAt,
      },
    });
  }
}

type ParsedSessionDateBound = {
  queryInstant: Date;
  isDateOnly: boolean;
};

type LockedWorkoutSessionRow = {
  id: string;
  userId: string;
  deletedAt: Date | null;
};

type LockedPersonalRecordRow = {
  id: string;
  exerciseId: string;
  metricType: string;
  sourceSessionId: string;
  isActive: boolean;
};
