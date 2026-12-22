export type SeedMuscleGroup = {
  code: string;
  name: string;
};

export type SeedExerciseMuscle = {
  muscleGroupCode: string;
  role: 'PRIMARY' | 'SECONDARY';
};

export type SeedExercise = {
  code: string;
  name: string;
  description: string;
  exerciseType: 'WEIGHTED' | 'BODYWEIGHT';
  muscleGroups: SeedExerciseMuscle[];
};

export const SEED_MUSCLE_GROUPS: SeedMuscleGroup[] = [
  { code: 'CHEST', name: 'Chest' },
  { code: 'BACK', name: 'Back' },
  { code: 'QUADS', name: 'Quads' },
  { code: 'HAMSTRINGS', name: 'Hamstrings' },
  { code: 'GLUTES', name: 'Glutes' },
  { code: 'SHOULDERS', name: 'Shoulders' },
  { code: 'BICEPS', name: 'Biceps' },
  { code: 'TRICEPS', name: 'Triceps' },
  { code: 'CORE', name: 'Core' },
  { code: 'CALVES', name: 'Calves' },
  { code: 'FOREARMS', name: 'Forearms' },
];

export const SEED_EXERCISES: SeedExercise[] = [
  {
    code: 'BARBELL_BENCH_PRESS',
    name: 'Barbell Bench Press',
    description: 'Flat barbell press for chest strength.',
    exerciseType: 'WEIGHTED',
    muscleGroups: [
      { muscleGroupCode: 'CHEST', role: 'PRIMARY' },
      { muscleGroupCode: 'TRICEPS', role: 'SECONDARY' },
      { muscleGroupCode: 'SHOULDERS', role: 'SECONDARY' },
    ],
  },
  {
    code: 'BACK_SQUAT',
    name: 'Back Squat',
    description: 'Barbell squat targeting the lower body.',
    exerciseType: 'WEIGHTED',
    muscleGroups: [
      { muscleGroupCode: 'QUADS', role: 'PRIMARY' },
      { muscleGroupCode: 'GLUTES', role: 'SECONDARY' },
      { muscleGroupCode: 'HAMSTRINGS', role: 'SECONDARY' },
    ],
  },
  {
    code: 'DEADLIFT',
    name: 'Deadlift',
    description: 'Conventional barbell deadlift.',
    exerciseType: 'WEIGHTED',
    muscleGroups: [
      { muscleGroupCode: 'HAMSTRINGS', role: 'PRIMARY' },
      { muscleGroupCode: 'GLUTES', role: 'SECONDARY' },
      { muscleGroupCode: 'BACK', role: 'SECONDARY' },
    ],
  },
  {
    code: 'OVERHEAD_PRESS',
    name: 'Overhead Press',
    description: 'Standing barbell overhead press.',
    exerciseType: 'WEIGHTED',
    muscleGroups: [
      { muscleGroupCode: 'SHOULDERS', role: 'PRIMARY' },
      { muscleGroupCode: 'TRICEPS', role: 'SECONDARY' },
    ],
  },
  {
    code: 'BARBELL_ROW',
    name: 'Barbell Row',
    description: 'Bent-over barbell row.',
    exerciseType: 'WEIGHTED',
    muscleGroups: [
      { muscleGroupCode: 'BACK', role: 'PRIMARY' },
      { muscleGroupCode: 'BICEPS', role: 'SECONDARY' },
    ],
  },
  {
    code: 'PULL_UP',
    name: 'Pull-Up',
    description: 'Bodyweight vertical pull.',
    exerciseType: 'BODYWEIGHT',
    muscleGroups: [
      { muscleGroupCode: 'BACK', role: 'PRIMARY' },
      { muscleGroupCode: 'BICEPS', role: 'SECONDARY' },
    ],
  },
  {
    code: 'PUSH_UP',
    name: 'Push-Up',
    description: 'Bodyweight horizontal press.',
    exerciseType: 'BODYWEIGHT',
    muscleGroups: [
      { muscleGroupCode: 'CHEST', role: 'PRIMARY' },
      { muscleGroupCode: 'TRICEPS', role: 'SECONDARY' },
      { muscleGroupCode: 'SHOULDERS', role: 'SECONDARY' },
    ],
  },
  {
    code: 'DIP',
    name: 'Dip',
    description: 'Parallel bar dip.',
    exerciseType: 'BODYWEIGHT',
    muscleGroups: [
      { muscleGroupCode: 'TRICEPS', role: 'PRIMARY' },
      { muscleGroupCode: 'CHEST', role: 'SECONDARY' },
      { muscleGroupCode: 'SHOULDERS', role: 'SECONDARY' },
    ],
  },
  {
    code: 'HANGING_LEG_RAISE',
    name: 'Hanging Leg Raise',
    description: 'Hanging core raise.',
    exerciseType: 'BODYWEIGHT',
    muscleGroups: [{ muscleGroupCode: 'CORE', role: 'PRIMARY' }],
  },
  {
    code: 'STANDING_CALF_RAISE',
    name: 'Standing Calf Raise',
    description: 'Weighted calf raise.',
    exerciseType: 'WEIGHTED',
    muscleGroups: [{ muscleGroupCode: 'CALVES', role: 'PRIMARY' }],
  },
  {
    code: 'FARMER_CARRY',
    name: 'Farmer Carry',
    description: 'Loaded carry for grip and trunk stability.',
    exerciseType: 'WEIGHTED',
    muscleGroups: [
      { muscleGroupCode: 'FOREARMS', role: 'PRIMARY' },
      { muscleGroupCode: 'CORE', role: 'SECONDARY' },
    ],
  },
];
