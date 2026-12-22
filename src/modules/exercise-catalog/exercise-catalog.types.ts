export type ExerciseType = 'WEIGHTED' | 'BODYWEIGHT';
export type MuscleRole = 'PRIMARY' | 'SECONDARY';

export type CatalogMuscleGroupMapping = {
  code: string;
  name: string;
  role: MuscleRole;
};

export type CatalogExercise = {
  id: string;
  code: string;
  name: string;
  exerciseType: ExerciseType;
  isActive: boolean;
  muscleGroups: CatalogMuscleGroupMapping[];
};

export type CatalogMuscleGroup = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
};

export type SearchActiveExercisesInput = {
  search?: string;
  muscleGroup?: string;
  exerciseType?: ExerciseType;
};
