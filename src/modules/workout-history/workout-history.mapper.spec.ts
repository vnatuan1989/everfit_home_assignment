import { KgStrategy } from '../unit-conversion/kg.strategy';
import { LbStrategy } from '../unit-conversion/lb.strategy';
import { UnitConversionRegistry } from '../unit-conversion/unit-conversion.registry';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import { assembleWorkoutHistorySessions } from './workout-history.mapper';

describe('workout-history.mapper', () => {
  const unitConversionService = new UnitConversionService(
    new UnitConversionRegistry(new KgStrategy(), new LbStrategy()),
  );

  it('assembles exercises and sets in deterministic order and converts kg to lb', () => {
    const assembled = assembleWorkoutHistorySessions({
      sessions: [
        {
          id: 'session-1',
          workoutDate: new Date('2026-12-21T01:00:00.000Z'),
          sourceType: 'MANUAL',
        },
      ],
      exercises: [
        {
          id: 'exercise-2',
          workoutSessionId: 'session-1',
          exerciseId: 'catalog-2',
          exerciseNameSnapshot: 'Push-Up',
          exerciseTypeSnapshot: 'BODYWEIGHT',
          position: 2,
        },
        {
          id: 'exercise-1',
          workoutSessionId: 'session-1',
          exerciseId: 'catalog-1',
          exerciseNameSnapshot: 'Barbell Bench Press',
          exerciseTypeSnapshot: 'WEIGHTED',
          position: 1,
        },
      ],
      sets: [
        {
          workoutExerciseId: 'exercise-1',
          workoutSessionId: 'session-1',
          setNumber: 2,
          reps: 8,
          originalWeight: { toString: () => '100.0000' },
          originalUnit: 'kg',
          weightKg: { toString: () => '100.0000' },
        },
        {
          workoutExerciseId: 'exercise-1',
          workoutSessionId: 'session-1',
          setNumber: 1,
          reps: 10,
          originalWeight: { toString: () => '100.0000' },
          originalUnit: 'kg',
          weightKg: { toString: () => '100.0000' },
        },
      ],
      displayUnit: 'lb',
      unitConversionService,
    });

    expect(
      assembled[0]?.exercises.map((exercise) => exercise.position),
    ).toEqual([1, 2]);
    expect(
      assembled[0]?.exercises[0]?.sets.map((set) => set.setNumber),
    ).toEqual([1, 2]);
    expect(assembled[0]?.exercises[0]?.sets[0]).toEqual({
      setNumber: 1,
      reps: 10,
      weight: 220.46,
      unit: 'lb',
      originalWeight: 100,
      originalUnit: 'kg',
    });
    expect(assembled[0]?.exercises[0]?.exerciseName).toBe(
      'Barbell Bench Press',
    );
  });

  it('keeps kilogram display weights at two decimal places', () => {
    const assembled = assembleWorkoutHistorySessions({
      sessions: [
        {
          id: 'session-1',
          workoutDate: new Date('2026-12-21T01:00:00.000Z'),
          sourceType: 'MANUAL',
        },
      ],
      exercises: [
        {
          id: 'exercise-1',
          workoutSessionId: 'session-1',
          exerciseId: 'catalog-1',
          exerciseNameSnapshot: 'Barbell Bench Press',
          exerciseTypeSnapshot: 'WEIGHTED',
          position: 1,
        },
      ],
      sets: [
        {
          workoutExerciseId: 'exercise-1',
          workoutSessionId: 'session-1',
          setNumber: 1,
          reps: 5,
          originalWeight: { toString: () => '135.0000' },
          originalUnit: 'lb',
          weightKg: { toString: () => '61.2350' },
        },
      ],
      displayUnit: 'kg',
      unitConversionService,
    });

    expect(assembled[0]?.exercises[0]?.sets[0]?.weight).toBe(61.24);
    expect(assembled[0]?.exercises[0]?.sets[0]?.originalWeight).toBe(135);
    expect(assembled[0]?.exercises[0]?.sets[0]?.originalUnit).toBe('lb');
  });
});
