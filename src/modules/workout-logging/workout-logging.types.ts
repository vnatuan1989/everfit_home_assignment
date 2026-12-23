import { AnomalyFlag } from '../anomaly-detection/anomaly-detection.types';
import { ExerciseType } from '../exercise-catalog/exercise-catalog.types';
import { NewPersonalRecordResponse } from '../personal-records/personal-records.types';
import { SOURCE_TYPES } from './workout-logging.constants';

export type SourceType = (typeof SOURCE_TYPES)[number];

export type LoggedWorkoutSet = {
  id: string;
  setNumber: number;
  reps: number;
  originalWeight: number;
  originalUnit: string;
  weightKg: number;
};

export type LoggedWorkoutExercise = {
  id: string;
  exerciseId: string;
  exerciseCode: string;
  exerciseName: string;
  exerciseType: ExerciseType;
  position: number;
  sets: LoggedWorkoutSet[];
};

export type LoggedWorkoutSession = {
  id: string;
  userId: string;
  workoutDate: string;
  sourceType: SourceType;
  createdAt: string;
  exercises: LoggedWorkoutExercise[];
  newPersonalRecords: NewPersonalRecordResponse[];
  anomaliesFlagged: AnomalyFlag[];
};

export type WorkoutWriteResult = {
  statusCode: number;
  body: LoggedWorkoutSession;
  isReplay: boolean;
};

export type ResolvedWorkoutExercise = {
  exerciseId: string;
  exerciseCode: string;
  exerciseName: string;
  exerciseType: ExerciseType;
  position: number;
  sets: Array<{
    setNumber: number;
    reps: number;
    originalWeight: string;
    originalUnit: string;
    weightKg: string;
  }>;
};
