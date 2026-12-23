import Decimal from 'decimal.js';
import {
  ANOMALY_SEVERITY_HIGH,
  ANOMALY_SEVERITY_LOW,
  ANOMALY_SEVERITY_MEDIUM,
  ANOMALY_TYPE_EXCESSIVE_REPS,
  ANOMALY_TYPE_EXCESSIVE_SETS,
  ANOMALY_TYPE_HIGH_FREQUENCY_LOGGING,
  ANOMALY_TYPE_WEIGHT_SPIKE,
  EXCESSIVE_REPS_THRESHOLD,
  EXCESSIVE_SETS_THRESHOLD,
  HIGH_FREQUENCY_SESSION_THRESHOLD,
  WEIGHT_SPIKE_HIGH_RATIO,
  WEIGHT_SPIKE_RATIO,
} from './anomaly-detection.constants';
import { AnomalyEvaluationInput, AnomalyFlag } from './anomaly-detection.types';

export function detectWorkoutAnomalies(
  input: AnomalyEvaluationInput,
): AnomalyFlag[] {
  const flags: AnomalyFlag[] = [];
  const exercisesById = groupExercises(input.exercises);

  const weightSpike = detectWeightSpike(
    exercisesById,
    input.baselineMaxWeightKgByExerciseId,
  );
  if (weightSpike) {
    flags.push(weightSpike);
  }

  const excessiveSets = detectExcessiveSets(exercisesById);
  if (excessiveSets) {
    flags.push(excessiveSets);
  }

  const excessiveReps = detectExcessiveReps(exercisesById);
  if (excessiveReps) {
    flags.push(excessiveReps);
  }

  if (input.recentSessionCount >= HIGH_FREQUENCY_SESSION_THRESHOLD) {
    flags.push({
      anomalyType: ANOMALY_TYPE_HIGH_FREQUENCY_LOGGING,
      severity: ANOMALY_SEVERITY_LOW,
      details: {
        recentSessionCount: input.recentSessionCount,
        threshold: HIGH_FREQUENCY_SESSION_THRESHOLD,
      },
    });
  }

  return flags;
}

function detectWeightSpike(
  exercisesById: Map<string, AnomalyEvaluationInput['exercises']>,
  baselineMaxWeightKgByExerciseId: ReadonlyMap<string, string>,
): AnomalyFlag | null {
  let highestRatio: Decimal | null = null;
  let observedWeightKg: string | null = null;
  let baselineWeightKg: string | null = null;
  let exerciseId: string | null = null;

  for (const [normalizedExerciseId, exercises] of exercisesById) {
    const baseline = baselineMaxWeightKgByExerciseId.get(normalizedExerciseId);
    if (!baseline) {
      continue;
    }

    const baselineWeight = new Decimal(baseline);
    if (baselineWeight.lte(0)) {
      continue;
    }

    const currentMax = maxWeightKg(exercises);
    if (!currentMax || currentMax.lte(0)) {
      continue;
    }

    const ratio = currentMax.div(baselineWeight);
    if (ratio.lt(WEIGHT_SPIKE_RATIO)) {
      continue;
    }

    if (!highestRatio || ratio.gt(highestRatio)) {
      highestRatio = ratio;
      observedWeightKg = currentMax.toFixed(4);
      baselineWeightKg = baselineWeight.toFixed(4);
      exerciseId = normalizedExerciseId;
    }
  }

  if (!highestRatio || !observedWeightKg || !baselineWeightKg || !exerciseId) {
    return null;
  }

  return {
    anomalyType: ANOMALY_TYPE_WEIGHT_SPIKE,
    severity: highestRatio.gte(WEIGHT_SPIKE_HIGH_RATIO)
      ? ANOMALY_SEVERITY_HIGH
      : ANOMALY_SEVERITY_MEDIUM,
    details: {
      exerciseId,
      observedWeightKg,
      baselineWeightKg,
      ratio: highestRatio.toFixed(4),
      thresholdRatio: WEIGHT_SPIKE_RATIO,
    },
  };
}

function detectExcessiveSets(
  exercisesById: Map<string, AnomalyEvaluationInput['exercises']>,
): AnomalyFlag | null {
  let maxSetCount = 0;
  let exerciseId: string | null = null;

  for (const [normalizedExerciseId, exercises] of exercisesById) {
    const setCount = exercises.reduce(
      (total, exercise) => total + exercise.sets.length,
      0,
    );
    if (setCount > maxSetCount) {
      maxSetCount = setCount;
      exerciseId = normalizedExerciseId;
    }
  }

  if (maxSetCount < EXCESSIVE_SETS_THRESHOLD || !exerciseId) {
    return null;
  }

  return {
    anomalyType: ANOMALY_TYPE_EXCESSIVE_SETS,
    severity: ANOMALY_SEVERITY_MEDIUM,
    details: {
      exerciseId,
      setCount: maxSetCount,
      threshold: EXCESSIVE_SETS_THRESHOLD,
    },
  };
}

function detectExcessiveReps(
  exercisesById: Map<string, AnomalyEvaluationInput['exercises']>,
): AnomalyFlag | null {
  let maxReps = 0;
  let exerciseId: string | null = null;

  for (const [normalizedExerciseId, exercises] of exercisesById) {
    for (const exercise of exercises) {
      for (const set of exercise.sets) {
        if (set.reps > maxReps) {
          maxReps = set.reps;
          exerciseId = normalizedExerciseId;
        }
      }
    }
  }

  if (maxReps < EXCESSIVE_REPS_THRESHOLD || !exerciseId) {
    return null;
  }

  return {
    anomalyType: ANOMALY_TYPE_EXCESSIVE_REPS,
    severity: ANOMALY_SEVERITY_MEDIUM,
    details: {
      exerciseId,
      reps: maxReps,
      threshold: EXCESSIVE_REPS_THRESHOLD,
    },
  };
}

function groupExercises(
  exercises: AnomalyEvaluationInput['exercises'],
): Map<string, AnomalyEvaluationInput['exercises']> {
  const grouped = new Map<string, AnomalyEvaluationInput['exercises']>();

  for (const exercise of exercises) {
    const exerciseId = exercise.exerciseId.toLowerCase();
    const current = grouped.get(exerciseId) ?? [];
    current.push({
      ...exercise,
      exerciseId,
    });
    grouped.set(exerciseId, current);
  }

  return grouped;
}

function maxWeightKg(
  exercises: AnomalyEvaluationInput['exercises'],
): Decimal | null {
  let currentMax: Decimal | null = null;

  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      const weightKg = new Decimal(set.weightKg);
      if (!currentMax || weightKg.gt(currentMax)) {
        currentMax = weightKg;
      }
    }
  }

  return currentMax;
}
