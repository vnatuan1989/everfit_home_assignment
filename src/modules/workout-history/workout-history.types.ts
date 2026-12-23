export type WorkoutHistoryCursorPayload = {
  workoutDate: string;
  id: string;
};

export type DecodedWorkoutHistoryCursor = {
  workoutDate: Date;
  id: string;
};

export type ParsedHistoryDateBound = {
  queryInstant: Date;
  inclusiveInstant: Date;
  isDateOnly: boolean;
};

export type WorkoutHistorySessionRow = {
  id: string;
  workoutDate: Date;
  sourceType: string;
};

export type WorkoutHistorySetResponse = {
  setNumber: number;
  reps: number;
  weight: number;
  unit: string;
  originalWeight: number;
  originalUnit: string;
};

export type WorkoutHistoryExerciseResponse = {
  id: string;
  exerciseId: string;
  exerciseName: string;
  exerciseType: string;
  position: number;
  sets: WorkoutHistorySetResponse[];
};

export type WorkoutHistorySessionResponse = {
  id: string;
  workoutDate: string;
  sourceType: string;
  exercises: WorkoutHistoryExerciseResponse[];
};

export type WorkoutHistoryPagination = {
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
};

export type WorkoutHistoryResponse = {
  data: WorkoutHistorySessionResponse[];
  pagination: WorkoutHistoryPagination;
  message: string | null;
};

export type HistoryExerciseRecord = {
  id: string;
  workoutSessionId: string;
  exerciseId: string;
  exerciseNameSnapshot: string;
  exerciseTypeSnapshot: string;
  position: number;
};

export type HistorySetRecord = {
  workoutExerciseId: string;
  workoutSessionId: string;
  setNumber: number;
  reps: number;
  originalWeight: { toString(): string };
  originalUnit: string;
  weightKg: { toString(): string };
};
