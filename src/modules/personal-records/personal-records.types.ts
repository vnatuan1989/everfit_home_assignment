import { ExerciseType } from '../exercise-catalog/exercise-catalog.types';
import { PR_METRIC_TYPES } from './personal-records.constants';

export type PrMetricType = (typeof PR_METRIC_TYPES)[number];

export type PrStorageUnit = 'KG' | 'KG_REPS' | 'REPS';

export type PrApiUnit = 'kg' | 'lb' | 'kg_reps' | 'lb_reps' | 'reps';

export type SessionPrSetInput = {
  setId: string;
  reps: number;
  weightKg: string;
};

export type SessionPrExerciseInput = {
  exerciseId: string;
  exerciseType: ExerciseType;
  sets: SessionPrSetInput[];
};

export type SessionPrEvaluationInput = {
  userId: string;
  sessionId: string;
  workoutDate: Date;
  exercises: SessionPrExerciseInput[];
};

export type PersonalRecordCandidate = {
  exerciseId: string;
  metricType: PrMetricType;
  value: string;
  unit: PrStorageUnit;
  sourceSessionId: string;
  sourceSetId: string | null;
  achievedAt: Date;
};

export type NewPersonalRecordResponse = {
  exerciseId: string;
  metricType: PrMetricType;
  value: number;
  unit: PrApiUnit;
  achievedAt: string;
};

export type PersistedPersonalRecord = {
  exerciseId: string;
  metricType: string;
  bestValue: { toString(): string };
  unit: string;
  achievedAt: Date;
};

export type ParsedPeriodBound = {
  queryInstant: Date;
  inclusiveInstant: Date;
  isDateOnly: boolean;
  responseInstant: Date;
};

export type PeriodBestMetricValue = {
  value: number;
  achievedAt: string;
  sourceSessionId: string;
};

export type PeriodBestComparisonMetric = {
  current: PeriodBestMetricValue | null;
  previous: PeriodBestMetricValue | null;
  delta: number | null;
  deltaPercent: number | null;
  isAllTimePR: boolean;
};

export type RecomputedPersonalRecord = {
  exerciseId: string;
  metricType: PrMetricType;
  status: 'RECOMPUTED' | 'INVALIDATED';
  newBestValueKg: number | null;
};

export type SoftDeleteWorkoutResponse = {
  id: string;
  deletedAt: string;
  recomputedPersonalRecords: RecomputedPersonalRecord[];
};
