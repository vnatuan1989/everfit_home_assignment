import { SEED_EXERCISES, SEED_MUSCLE_GROUPS } from '../../../prisma/seed-data';

const REQUIRED_MUSCLE_GROUP_CODES = [
  'CHEST',
  'BACK',
  'QUADS',
  'HAMSTRINGS',
  'GLUTES',
  'SHOULDERS',
  'BICEPS',
  'TRICEPS',
  'CORE',
  'CALVES',
  'FOREARMS',
];

const REQUIRED_WEIGHTED_EXERCISES = [
  'Barbell Bench Press',
  'Back Squat',
  'Deadlift',
  'Overhead Press',
  'Barbell Row',
];

const REQUIRED_BODYWEIGHT_EXERCISES = [
  'Pull-Up',
  'Push-Up',
  'Dip',
  'Hanging Leg Raise',
];

describe('prisma seed-data invariants', () => {
  it('defines the required muscle groups within column limits', () => {
    const actualCodes = SEED_MUSCLE_GROUPS.map(
      (muscleGroup) => muscleGroup.code,
    );

    expect(actualCodes).toEqual(REQUIRED_MUSCLE_GROUP_CODES);
    expect(new Set(actualCodes).size).toBe(actualCodes.length);

    for (const muscleGroup of SEED_MUSCLE_GROUPS) {
      expect(muscleGroup.code.length).toBeGreaterThan(0);
      expect(muscleGroup.code.length).toBeLessThanOrEqual(50);
      expect(muscleGroup.name.length).toBeGreaterThan(0);
      expect(muscleGroup.name.length).toBeLessThanOrEqual(100);
    }
  });

  it('defines weighted and bodyweight exercises with valid catalog constraints', () => {
    const muscleGroupCodes = new Set(
      SEED_MUSCLE_GROUPS.map((muscleGroup) => muscleGroup.code),
    );
    const exerciseCodes = SEED_EXERCISES.map((exercise) => exercise.code);
    const exerciseNames = SEED_EXERCISES.map((exercise) => exercise.name);

    expect(new Set(exerciseCodes).size).toBe(exerciseCodes.length);

    for (const requiredName of REQUIRED_WEIGHTED_EXERCISES) {
      const exercise = SEED_EXERCISES.find(
        (item) => item.name === requiredName,
      );
      expect(exercise?.exerciseType).toBe('WEIGHTED');
    }

    for (const requiredName of REQUIRED_BODYWEIGHT_EXERCISES) {
      const exercise = SEED_EXERCISES.find(
        (item) => item.name === requiredName,
      );
      expect(exercise?.exerciseType).toBe('BODYWEIGHT');
    }

    for (const exercise of SEED_EXERCISES) {
      expect(exercise.code.length).toBeGreaterThan(0);
      expect(exercise.code.length).toBeLessThanOrEqual(50);
      expect(exercise.name.length).toBeGreaterThan(0);
      expect(exercise.name.length).toBeLessThanOrEqual(150);
      expect(['WEIGHTED', 'BODYWEIGHT']).toContain(exercise.exerciseType);

      const primaryMappings = exercise.muscleGroups.filter(
        (mapping) => mapping.role === 'PRIMARY',
      );
      expect(primaryMappings).toHaveLength(1);

      const mappingCodes = exercise.muscleGroups.map(
        (mapping) => mapping.muscleGroupCode,
      );
      expect(new Set(mappingCodes).size).toBe(mappingCodes.length);

      for (const mapping of exercise.muscleGroups) {
        expect(['PRIMARY', 'SECONDARY']).toContain(mapping.role);
        expect(muscleGroupCodes.has(mapping.muscleGroupCode)).toBe(true);
      }
    }

    expect(exerciseNames).toEqual(
      expect.arrayContaining(REQUIRED_WEIGHTED_EXERCISES),
    );
    expect(exerciseNames).toEqual(
      expect.arrayContaining(REQUIRED_BODYWEIGHT_EXERCISES),
    );
  });
});
