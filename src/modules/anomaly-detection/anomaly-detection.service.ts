import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { HIGH_FREQUENCY_WINDOW_MS } from './anomaly-detection.constants';
import { detectWorkoutAnomalies } from './anomaly-detector';
import { AnomalyDetectionRepository } from './anomaly-detection.repository';
import { AnomalyExerciseInput, AnomalyFlag } from './anomaly-detection.types';

type TransactionClient = Prisma.TransactionClient;

@Injectable()
export class AnomalyDetectionService {
  constructor(
    private readonly anomalyDetectionRepository: AnomalyDetectionRepository,
  ) {}

  async evaluateAndPersistSessionAnomalies(
    tx: TransactionClient,
    input: {
      userId: string;
      sessionId: string;
      exercises: AnomalyExerciseInput[];
    },
  ): Promise<AnomalyFlag[]> {
    const userId = input.userId.toLowerCase();
    const sessionId = input.sessionId.toLowerCase();
    const exercises = input.exercises.map((exercise) => ({
      exerciseId: exercise.exerciseId.toLowerCase(),
      sets: exercise.sets,
    }));
    const baselineMaxWeightKgByExerciseId =
      await this.anomalyDetectionRepository.findBaselineMaxWeightKgByExerciseId(
        tx,
        userId,
        exercises.map((exercise) => exercise.exerciseId),
        sessionId,
      );
    const recentSessionCount =
      await this.anomalyDetectionRepository.countRecentActiveSessions(
        tx,
        userId,
        HIGH_FREQUENCY_WINDOW_MS,
      );
    const flags = detectWorkoutAnomalies({
      userId,
      sessionId,
      exercises,
      baselineMaxWeightKgByExerciseId,
      recentSessionCount,
    });

    await this.anomalyDetectionRepository.insertAnomalies(tx, sessionId, flags);
    return flags;
  }
}
