import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import { DISPLAY_WEIGHT_DECIMAL_PLACES } from './workout-history.constants';
import {
  HistoryExerciseRecord,
  HistorySetRecord,
  WorkoutHistoryExerciseResponse,
  WorkoutHistorySessionResponse,
  WorkoutHistorySessionRow,
  WorkoutHistorySetResponse,
} from './workout-history.types';

export function assembleWorkoutHistorySessions(params: {
  sessions: WorkoutHistorySessionRow[];
  exercises: HistoryExerciseRecord[];
  sets: HistorySetRecord[];
  displayUnit: string;
  unitConversionService: UnitConversionService;
}): WorkoutHistorySessionResponse[] {
  const exercisesBySessionId = groupBySessionId(params.exercises);
  const setsByExerciseId = groupSetsByExerciseId(params.sets);

  return params.sessions.map((session) => {
    const sessionExercises = [
      ...(exercisesBySessionId.get(session.id) ?? []),
    ].sort((left, right) => left.position - right.position);

    return {
      id: session.id,
      workoutDate: toIsoString(session.workoutDate),
      sourceType: session.sourceType,
      exercises: sessionExercises.map((exercise) =>
        toExerciseResponse(
          exercise,
          setsByExerciseId.get(exercise.id) ?? [],
          params.displayUnit,
          params.unitConversionService,
        ),
      ),
    };
  });
}

function toExerciseResponse(
  exercise: HistoryExerciseRecord,
  sets: HistorySetRecord[],
  displayUnit: string,
  unitConversionService: UnitConversionService,
): WorkoutHistoryExerciseResponse {
  return {
    id: exercise.id,
    exerciseId: exercise.exerciseId,
    exerciseName: exercise.exerciseNameSnapshot,
    exerciseType: exercise.exerciseTypeSnapshot,
    position: exercise.position,
    sets: [...sets]
      .sort((left, right) => left.setNumber - right.setNumber)
      .map((set) => toSetResponse(set, displayUnit, unitConversionService)),
  };
}

function toSetResponse(
  set: HistorySetRecord,
  displayUnit: string,
  unitConversionService: UnitConversionService,
): WorkoutHistorySetResponse {
  const displayWeight = unitConversionService.fromKg(
    set.weightKg.toString(),
    displayUnit,
    DISPLAY_WEIGHT_DECIMAL_PLACES,
  );

  return {
    setNumber: set.setNumber,
    reps: set.reps,
    weight: displayWeight.toNumber(),
    unit: displayUnit,
    originalWeight: Number(set.originalWeight.toString()),
    originalUnit: set.originalUnit,
  };
}

function groupBySessionId(
  exercises: HistoryExerciseRecord[],
): Map<string, HistoryExerciseRecord[]> {
  const grouped = new Map<string, HistoryExerciseRecord[]>();

  for (const exercise of exercises) {
    const current = grouped.get(exercise.workoutSessionId) ?? [];
    current.push(exercise);
    grouped.set(exercise.workoutSessionId, current);
  }

  return grouped;
}

function groupSetsByExerciseId(
  sets: HistorySetRecord[],
): Map<string, HistorySetRecord[]> {
  const grouped = new Map<string, HistorySetRecord[]>();

  for (const set of sets) {
    const current = grouped.get(set.workoutExerciseId) ?? [];
    current.push(set);
    grouped.set(set.workoutExerciseId, current);
  }

  return grouped;
}

function toIsoString(value: Date): string {
  return value.toISOString();
}
