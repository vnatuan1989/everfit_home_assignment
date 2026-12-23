import {
  ANOMALY_SEVERITIES,
  ANOMALY_TYPES,
} from './anomaly-detection.constants';

export type AnomalyType = (typeof ANOMALY_TYPES)[number];
export type AnomalySeverity = (typeof ANOMALY_SEVERITIES)[number];

export type AnomalyFlag = {
  anomalyType: AnomalyType;
  severity: AnomalySeverity;
  details: Record<string, string | number | null>;
};

export type AnomalySetInput = {
  reps: number;
  weightKg: string;
};

export type AnomalyExerciseInput = {
  exerciseId: string;
  sets: AnomalySetInput[];
};

export type AnomalyEvaluationInput = {
  userId: string;
  sessionId: string;
  exercises: AnomalyExerciseInput[];
  baselineMaxWeightKgByExerciseId: ReadonlyMap<string, string>;
  recentSessionCount: number;
};
