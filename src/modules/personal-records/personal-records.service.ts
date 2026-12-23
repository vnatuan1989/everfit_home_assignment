import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  calculateBestCandidateForMetric,
  calculateSessionPersonalRecordCandidates,
} from './personal-record-calculator';
import { toNewPersonalRecordResponse } from './personal-records.mapper';
import {
  PR_INVALIDATION_REASON_SESSION_DELETED,
  PR_STATUS_INVALIDATED,
  PR_STATUS_RECOMPUTED,
} from './personal-records.constants';
import { PersonalRecordsRepository } from './personal-records.repository';
import {
  NewPersonalRecordResponse,
  PrMetricType,
  RecomputedPersonalRecord,
  SessionPrEvaluationInput,
} from './personal-records.types';

type TransactionClient = Prisma.TransactionClient;

@Injectable()
export class PersonalRecordsService {
  constructor(
    private readonly personalRecordsRepository: PersonalRecordsRepository,
  ) {}

  async evaluateAndPersistSessionPrs(
    tx: TransactionClient,
    input: SessionPrEvaluationInput,
  ): Promise<NewPersonalRecordResponse[]> {
    const candidates = calculateSessionPersonalRecordCandidates(input);
    const newPersonalRecords: NewPersonalRecordResponse[] = [];

    for (const candidate of candidates) {
      const upserted = await this.personalRecordsRepository.upsertIfBetter(
        tx,
        input.userId,
        candidate,
      );
      if (!upserted) {
        continue;
      }

      await this.personalRecordsRepository.insertHistory(
        tx,
        input.userId,
        candidate,
      );
      newPersonalRecords.push(toNewPersonalRecordResponse(upserted));
    }

    return newPersonalRecords;
  }

  async findSessionForSoftDelete(
    tx: TransactionClient,
    sessionId: string,
  ): Promise<{
    id: string;
    userId: string;
    deletedAt: Date | null;
  } | null> {
    return this.personalRecordsRepository.findSessionForSoftDelete(
      tx,
      sessionId.toLowerCase(),
    );
  }

  async lockPersonalRecordsForSoftDelete(
    tx: TransactionClient,
    userId: string,
    exerciseIds: string[],
  ): Promise<void> {
    const sortedExerciseIds = [...new Set(exerciseIds)].sort();
    await this.personalRecordsRepository.lockPersonalRecordsForUpdate(
      tx,
      userId.toLowerCase(),
      sortedExerciseIds,
    );
  }

  async lockSessionForSoftDelete(
    tx: TransactionClient,
    sessionId: string,
  ): Promise<{
    id: string;
    userId: string;
    deletedAt: Date | null;
  } | null> {
    return this.personalRecordsRepository.lockSessionForNoKeyUpdate(
      tx,
      sessionId.toLowerCase(),
    );
  }

  async findSessionExerciseIds(
    tx: TransactionClient,
    sessionId: string,
  ): Promise<string[]> {
    return this.personalRecordsRepository.findSessionExerciseIds(
      tx,
      sessionId.toLowerCase(),
    );
  }

  async softDeleteSession(
    tx: TransactionClient,
    params: {
      sessionId: string;
      deletedAt: Date;
      deletedBy: string | null;
      deletionReason: string | null;
    },
  ): Promise<void> {
    await this.personalRecordsRepository.softDeleteSession(
      tx,
      params.sessionId,
      params.deletedAt,
      params.deletedBy,
      params.deletionReason,
    );
  }

  async rebuildPrsAfterSessionDelete(
    tx: TransactionClient,
    params: {
      userId: string;
      sessionId: string;
      exerciseIds: string[];
      invalidatedAt: Date;
    },
  ): Promise<RecomputedPersonalRecord[]> {
    const normalizedUserId = params.userId.toLowerCase();
    const normalizedSessionId = params.sessionId.toLowerCase();
    const sortedExerciseIds = [...new Set(params.exerciseIds)].sort();
    const lockedRecords =
      await this.personalRecordsRepository.lockPersonalRecordsForUpdate(
        tx,
        normalizedUserId,
        sortedExerciseIds,
      );

    await this.personalRecordsRepository.invalidateHistoryForSession(
      tx,
      normalizedUserId,
      normalizedSessionId,
      params.invalidatedAt,
      PR_INVALIDATION_REASON_SESSION_DELETED,
    );

    const recomputed: RecomputedPersonalRecord[] = [];
    const remainingSessionsByExerciseId = new Map<
      string,
      SessionPrEvaluationInput[]
    >();

    for (const lockedRecord of lockedRecords) {
      if (
        !lockedRecord.isActive ||
        lockedRecord.sourceSessionId.toLowerCase() !== normalizedSessionId
      ) {
        continue;
      }

      let remainingInputs = remainingSessionsByExerciseId.get(
        lockedRecord.exerciseId,
      );
      if (!remainingInputs) {
        const remainingSessions =
          await this.personalRecordsRepository.findActiveSessionsForExercise(
            {
              userId: normalizedUserId,
              exerciseId: lockedRecord.exerciseId,
            },
            tx,
          );
        remainingInputs = remainingSessions.map((session) =>
          toSessionEvaluationInput(normalizedUserId, session),
        );
        remainingSessionsByExerciseId.set(
          lockedRecord.exerciseId,
          remainingInputs,
        );
      }

      const replacement = calculateBestCandidateForMetric(
        remainingInputs,
        lockedRecord.exerciseId,
        toMetricType(lockedRecord.metricType),
      );

      if (replacement) {
        await this.personalRecordsRepository.replaceSnapshot(
          tx,
          normalizedUserId,
          replacement,
        );
        recomputed.push({
          exerciseId: lockedRecord.exerciseId,
          metricType: toMetricType(lockedRecord.metricType),
          status: PR_STATUS_RECOMPUTED,
          newBestValueKg: Number(replacement.value),
        });
        continue;
      }

      await this.personalRecordsRepository.invalidateSnapshot(
        tx,
        normalizedUserId,
        lockedRecord.exerciseId,
        lockedRecord.metricType,
        params.invalidatedAt,
        PR_INVALIDATION_REASON_SESSION_DELETED,
      );
      recomputed.push({
        exerciseId: lockedRecord.exerciseId,
        metricType: toMetricType(lockedRecord.metricType),
        status: PR_STATUS_INVALIDATED,
        newBestValueKg: null,
      });
    }

    return recomputed;
  }
}

function toSessionEvaluationInput(
  userId: string,
  session: {
    id: string;
    workoutDate: Date;
    workoutExercises: Array<{
      exerciseId: string;
      exerciseTypeSnapshot: string;
      workoutSets: Array<{
        id: string;
        reps: number;
        weightKg: { toFixed(digits: number): string };
      }>;
    }>;
  },
): SessionPrEvaluationInput {
  return {
    userId,
    sessionId: session.id,
    workoutDate: session.workoutDate,
    exercises: session.workoutExercises.map((exercise) => ({
      exerciseId: exercise.exerciseId,
      exerciseType: toExerciseType(exercise.exerciseTypeSnapshot),
      sets: exercise.workoutSets.map((set) => ({
        setId: set.id,
        reps: set.reps,
        weightKg: set.weightKg.toFixed(4),
      })),
    })),
  };
}

function toExerciseType(value: string): 'WEIGHTED' | 'BODYWEIGHT' {
  if (value === 'WEIGHTED' || value === 'BODYWEIGHT') {
    return value;
  }

  throw new Error(`Unsupported exercise type snapshot '${value}'`);
}

function toMetricType(value: string): PrMetricType {
  if (
    value === 'MAX_WEIGHT' ||
    value === 'MAX_SET_VOLUME' ||
    value === 'ESTIMATED_1RM' ||
    value === 'MAX_REPS' ||
    value === 'MAX_SESSION_REPS'
  ) {
    return value;
  }

  throw new Error(`Unsupported personal record metric type '${value}'`);
}
