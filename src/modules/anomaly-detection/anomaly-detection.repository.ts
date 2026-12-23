import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { ANOMALY_STATUS_OPEN } from './anomaly-detection.constants';
import { AnomalyFlag } from './anomaly-detection.types';

type TransactionClient = Prisma.TransactionClient;

type BaselineMaxWeightRow = {
  exerciseId: string;
  maxWeightKg: Prisma.Decimal | string | null;
};

type RecentSessionCountRow = {
  count: number | bigint | string;
};

@Injectable()
export class AnomalyDetectionRepository {
  async findBaselineMaxWeightKgByExerciseId(
    tx: TransactionClient,
    userId: string,
    exerciseIds: string[],
    excludeSessionId: string,
  ): Promise<Map<string, string>> {
    const normalizedUserId = userId.toLowerCase();
    const normalizedExcludeSessionId = excludeSessionId.toLowerCase();
    const normalizedExerciseIds = [
      ...new Set(exerciseIds.map((exerciseId) => exerciseId.toLowerCase())),
    ];
    const baseline = new Map<string, string>();

    if (normalizedExerciseIds.length === 0) {
      return baseline;
    }

    const exerciseIdSql = Prisma.join(
      normalizedExerciseIds.map(
        (exerciseId) => Prisma.sql`${exerciseId}::uuid`,
      ),
    );
    const rows = await tx.$queryRaw<BaselineMaxWeightRow[]>`
      SELECT
        we.exercise_id AS "exerciseId",
        MAX(ws.weight_kg) AS "maxWeightKg"
      FROM workout_sets ws
      JOIN workout_exercises we
        ON we.id = ws.workout_exercise_id
       AND we.workout_session_id = ws.workout_session_id
      JOIN workout_sessions s
        ON s.id = ws.workout_session_id
      WHERE s.user_id = ${normalizedUserId}::uuid
        AND s.deleted_at IS NULL
        AND s.id <> ${normalizedExcludeSessionId}::uuid
        AND we.exercise_id IN (${exerciseIdSql})
      GROUP BY we.exercise_id
    `;

    for (const row of rows) {
      if (row.maxWeightKg === null) {
        continue;
      }

      baseline.set(
        row.exerciseId.toLowerCase(),
        new Decimal(row.maxWeightKg.toString()).toFixed(4),
      );
    }

    return baseline;
  }

  async countRecentActiveSessions(
    tx: TransactionClient,
    userId: string,
    windowMs: number,
  ): Promise<number> {
    if (!Number.isInteger(windowMs) || windowMs <= 0) {
      throw new Error('windowMs must be a positive integer');
    }

    const normalizedUserId = userId.toLowerCase();
    const rows = await tx.$queryRaw<RecentSessionCountRow[]>`
      SELECT COUNT(*)::int AS "count"
      FROM workout_sessions
      WHERE user_id = ${normalizedUserId}::uuid
        AND deleted_at IS NULL
        AND created_at >= NOW() - (${windowMs}::double precision * INTERVAL '1 millisecond')
    `;

    const count = rows[0]?.count;
    if (count === undefined) {
      return 0;
    }

    return Number(count);
  }

  async insertAnomalies(
    tx: TransactionClient,
    sessionId: string,
    flags: AnomalyFlag[],
  ): Promise<void> {
    if (flags.length === 0) {
      return;
    }

    await tx.workoutAnomaly.createMany({
      data: flags.map((flag) => ({
        workoutSessionId: sessionId.toLowerCase(),
        anomalyType: flag.anomalyType,
        severity: flag.severity,
        status: ANOMALY_STATUS_OPEN,
        details: flag.details,
      })),
    });
  }
}
