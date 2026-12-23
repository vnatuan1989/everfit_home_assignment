import { Prisma } from '@prisma/client';
import { AnomalyFlag } from '../anomaly-detection/anomaly-detection.types';
import { ExerciseType } from '../exercise-catalog/exercise-catalog.types';
import { NewPersonalRecordResponse } from '../personal-records/personal-records.types';
import {
  LoggedWorkoutExercise,
  LoggedWorkoutSession,
  SourceType,
} from './workout-logging.types';
import { SOURCE_TYPES } from './workout-logging.constants';

type SessionWithExercises = Prisma.WorkoutSessionGetPayload<{
  include: {
    workoutExercises: {
      include: {
        exercise: true;
        workoutSets: true;
      };
    };
  };
}>;

export function toWorkoutSessionResponse(
  session: SessionWithExercises,
  newPersonalRecords: NewPersonalRecordResponse[] = [],
  anomaliesFlagged: AnomalyFlag[] = [],
): LoggedWorkoutSession {
  const exercises = [...session.workoutExercises]
    .sort((left, right) => left.position - right.position)
    .map((exercise) => toLoggedExercise(exercise));

  return {
    id: session.id,
    userId: session.userId,
    workoutDate: session.workoutDate.toISOString(),
    sourceType: toSourceType(session.sourceType),
    createdAt: session.createdAt.toISOString(),
    exercises,
    newPersonalRecords,
    anomaliesFlagged,
  };
}

function toLoggedExercise(
  exercise: SessionWithExercises['workoutExercises'][number],
): LoggedWorkoutExercise {
  return {
    id: exercise.id,
    exerciseId: exercise.exerciseId,
    exerciseCode: exercise.exercise.code,
    exerciseName: exercise.exerciseNameSnapshot,
    exerciseType: toExerciseType(exercise.exerciseTypeSnapshot),
    position: exercise.position,
    sets: [...exercise.workoutSets]
      .sort((left, right) => left.setNumber - right.setNumber)
      .map((set) => ({
        id: set.id,
        setNumber: set.setNumber,
        reps: set.reps,
        originalWeight: decimalToNumber(set.originalWeight),
        originalUnit: set.originalUnit,
        weightKg: decimalToNumber(set.weightKg),
      })),
  };
}

function toSourceType(value: string): SourceType {
  if ((SOURCE_TYPES as readonly string[]).includes(value)) {
    return value as SourceType;
  }

  return 'MANUAL';
}

function toExerciseType(value: string): ExerciseType {
  if (value === 'WEIGHTED' || value === 'BODYWEIGHT') {
    return value;
  }

  throw new Error(`Unsupported exercise type snapshot '${value}'`);
}

function decimalToNumber(value: Prisma.Decimal): number {
  return Number(value.toFixed(4));
}
