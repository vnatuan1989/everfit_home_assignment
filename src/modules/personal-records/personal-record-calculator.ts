import Decimal from 'decimal.js';
import {
  EPLEY_REPS_DIVISOR,
  METRIC_ESTIMATED_1RM,
  METRIC_MAX_REPS,
  METRIC_MAX_SESSION_REPS,
  METRIC_MAX_SET_VOLUME,
  METRIC_MAX_WEIGHT,
  PR_UNIT_KG,
  PR_UNIT_KG_REPS,
  PR_UNIT_REPS,
  PR_VALUE_DECIMAL_PLACES,
} from './personal-records.constants';
import {
  PersonalRecordCandidate,
  PrMetricType,
  SessionPrEvaluationInput,
  SessionPrExerciseInput,
  SessionPrSetInput,
} from './personal-records.types';

type RankedSetCandidate = {
  setId: string;
  value: Decimal;
};

export function calculateSessionPersonalRecordCandidates(
  input: SessionPrEvaluationInput,
): PersonalRecordCandidate[] {
  const exercisesById = groupExercisesById(input.exercises);
  const candidates: PersonalRecordCandidate[] = [];

  for (const exerciseId of [...exercisesById.keys()].sort()) {
    const groupedExercises = exercisesById.get(exerciseId);
    if (!groupedExercises || groupedExercises.length === 0) {
      continue;
    }

    const exerciseType = groupedExercises[0]?.exerciseType;
    if (!exerciseType) {
      continue;
    }

    const sets = groupedExercises.flatMap((exercise) => exercise.sets);
    if (sets.length === 0) {
      continue;
    }

    if (exerciseType === 'WEIGHTED') {
      candidates.push(...buildWeightedCandidates(input, exerciseId, sets));
      continue;
    }

    candidates.push(...buildBodyweightCandidates(input, exerciseId, sets));
  }

  return candidates.sort(compareCandidateLockOrder);
}

export function calculateEstimatedOneRepMax(
  weightKg: Decimal,
  reps: number,
): Decimal {
  return weightKg
    .times(new Decimal(1).plus(new Decimal(reps).div(EPLEY_REPS_DIVISOR)))
    .toDecimalPlaces(PR_VALUE_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);
}

export function calculateSetVolume(weightKg: Decimal, reps: number): Decimal {
  return weightKg
    .times(reps)
    .toDecimalPlaces(PR_VALUE_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);
}

export function calculateBestCandidateForMetric(
  sessions: SessionPrEvaluationInput[],
  exerciseId: string,
  metricType: PrMetricType,
): PersonalRecordCandidate | null {
  const candidates: PersonalRecordCandidate[] = [];

  for (const session of sessions) {
    const sessionCandidates = calculateSessionPersonalRecordCandidates(session);
    for (const candidate of sessionCandidates) {
      if (
        candidate.exerciseId === exerciseId &&
        candidate.metricType === metricType
      ) {
        candidates.push(candidate);
      }
    }
  }

  return selectBestPersonalRecordCandidate(candidates);
}

export function selectBestPersonalRecordCandidate(
  candidates: PersonalRecordCandidate[],
): PersonalRecordCandidate | null {
  let best: PersonalRecordCandidate | null = null;

  for (const candidate of candidates) {
    if (!best || isBetterPersonalRecord(candidate, best)) {
      best = candidate;
    }
  }

  return best;
}

export function isBetterPersonalRecord(
  candidate: PersonalRecordCandidate,
  current: PersonalRecordCandidate,
): boolean {
  const candidateValue = new Decimal(candidate.value);
  const currentValue = new Decimal(current.value);
  if (candidateValue.gt(currentValue)) {
    return true;
  }

  if (candidateValue.lt(currentValue)) {
    return false;
  }

  const candidateTime = candidate.achievedAt.getTime();
  const currentTime = current.achievedAt.getTime();
  if (candidateTime < currentTime) {
    return true;
  }

  if (candidateTime > currentTime) {
    return false;
  }

  return resolveSourceId(candidate) < resolveSourceId(current);
}

function buildWeightedCandidates(
  input: SessionPrEvaluationInput,
  exerciseId: string,
  sets: SessionPrSetInput[],
): PersonalRecordCandidate[] {
  const maxWeight = selectBestSet(sets, (set) => new Decimal(set.weightKg));
  const maxVolume = selectBestSet(sets, (set) =>
    calculateSetVolume(new Decimal(set.weightKg), set.reps),
  );
  const estimatedOneRepMax = selectBestSet(sets, (set) =>
    calculateEstimatedOneRepMax(new Decimal(set.weightKg), set.reps),
  );

  return [
    toSetCandidate(input, exerciseId, METRIC_MAX_WEIGHT, maxWeight, PR_UNIT_KG),
    toSetCandidate(
      input,
      exerciseId,
      METRIC_MAX_SET_VOLUME,
      maxVolume,
      PR_UNIT_KG_REPS,
    ),
    toSetCandidate(
      input,
      exerciseId,
      METRIC_ESTIMATED_1RM,
      estimatedOneRepMax,
      PR_UNIT_KG,
    ),
  ].filter((candidate): candidate is PersonalRecordCandidate =>
    Boolean(candidate),
  );
}

function buildBodyweightCandidates(
  input: SessionPrEvaluationInput,
  exerciseId: string,
  sets: SessionPrSetInput[],
): PersonalRecordCandidate[] {
  const maxReps = selectBestSet(sets, (set) => new Decimal(set.reps));
  const sessionReps = sets.reduce(
    (total, set) => total.plus(set.reps),
    new Decimal(0),
  );
  const candidates: PersonalRecordCandidate[] = [];

  const maxRepsCandidate = toSetCandidate(
    input,
    exerciseId,
    METRIC_MAX_REPS,
    maxReps,
    PR_UNIT_REPS,
  );
  if (maxRepsCandidate) {
    candidates.push(maxRepsCandidate);
  }

  if (sessionReps.gt(0)) {
    candidates.push({
      exerciseId,
      metricType: METRIC_MAX_SESSION_REPS,
      value: sessionReps.toFixed(PR_VALUE_DECIMAL_PLACES),
      unit: PR_UNIT_REPS,
      sourceSessionId: input.sessionId,
      sourceSetId: null,
      achievedAt: input.workoutDate,
    });
  }

  return candidates;
}

function selectBestSet(
  sets: SessionPrSetInput[],
  readValue: (set: SessionPrSetInput) => Decimal,
): RankedSetCandidate | null {
  let best: RankedSetCandidate | null = null;

  for (const set of sets) {
    const value = readValue(set).toDecimalPlaces(
      PR_VALUE_DECIMAL_PLACES,
      Decimal.ROUND_HALF_UP,
    );
    if (value.lte(0)) {
      continue;
    }

    if (
      !best ||
      value.gt(best.value) ||
      (value.eq(best.value) && set.setId < best.setId)
    ) {
      best = { setId: set.setId, value };
    }
  }

  return best;
}

function toSetCandidate(
  input: SessionPrEvaluationInput,
  exerciseId: string,
  metricType: PrMetricType,
  rankedSet: RankedSetCandidate | null,
  unit: PersonalRecordCandidate['unit'],
): PersonalRecordCandidate | null {
  if (!rankedSet) {
    return null;
  }

  return {
    exerciseId,
    metricType,
    value: rankedSet.value.toFixed(PR_VALUE_DECIMAL_PLACES),
    unit,
    sourceSessionId: input.sessionId,
    sourceSetId: rankedSet.setId,
    achievedAt: input.workoutDate,
  };
}

function groupExercisesById(
  exercises: SessionPrExerciseInput[],
): Map<string, SessionPrExerciseInput[]> {
  const grouped = new Map<string, SessionPrExerciseInput[]>();

  for (const exercise of exercises) {
    const current = grouped.get(exercise.exerciseId) ?? [];
    current.push(exercise);
    grouped.set(exercise.exerciseId, current);
  }

  return grouped;
}

function compareCandidateLockOrder(
  left: PersonalRecordCandidate,
  right: PersonalRecordCandidate,
): number {
  if (left.exerciseId !== right.exerciseId) {
    return left.exerciseId < right.exerciseId ? -1 : 1;
  }

  if (left.metricType === right.metricType) {
    return 0;
  }

  return left.metricType < right.metricType ? -1 : 1;
}

function resolveSourceId(candidate: PersonalRecordCandidate): string {
  return candidate.sourceSetId ?? candidate.sourceSessionId;
}
