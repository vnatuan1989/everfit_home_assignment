import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PersonalRecordCandidate } from './personal-records.types';

type TransactionClient = Prisma.TransactionClient;

type UpsertedPersonalRecordRow = {
  exerciseId: string;
  metricType: string;
  bestValue: Prisma.Decimal;
  unit: string;
  achievedAt: Date;
};

@Injectable()
export class PersonalRecordsRepository {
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
}
