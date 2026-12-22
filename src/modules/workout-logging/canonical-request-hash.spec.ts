import { hashCanonicalWorkoutRequest } from './canonical-request-hash';
import { CreateWorkoutDto } from './create-workout.dto';

const BASE_PAYLOAD: CreateWorkoutDto = {
  userId: '550e8400-e29b-41d4-a716-446655440000',
  workoutDate: '2026-12-21T08:00:00+07:00',
  sourceType: 'MANUAL',
  exercises: [
    {
      exerciseId: 'A1B2C3D4-E5F6-4789-ABCD-1234567890AB',
      sets: [{ reps: 10, weight: 135, unit: 'LB' }],
    },
  ],
};

describe('hashCanonicalWorkoutRequest', () => {
  it('is stable across JSON key order and equivalent timezone offsets', () => {
    const reorderedPayload: CreateWorkoutDto = {
      exercises: [
        {
          sets: [{ unit: 'lb', weight: 135, reps: 10 }],
          exerciseId: 'a1b2c3d4-e5f6-4789-abcd-1234567890ab',
        },
      ],
      workoutDate: '2026-12-21T01:00:00.000Z',
      userId: '550E8400-E29B-41D4-A716-446655440000',
      sourceType: 'MANUAL',
    };

    expect(hashCanonicalWorkoutRequest(BASE_PAYLOAD)).toBe(
      hashCanonicalWorkoutRequest(reorderedPayload),
    );
  });

  it('changes when reps, weight, unit, exerciseId, or workoutDate change', () => {
    const baselineHash = hashCanonicalWorkoutRequest(BASE_PAYLOAD);

    expect(
      hashCanonicalWorkoutRequest({
        ...BASE_PAYLOAD,
        exercises: [
          {
            exerciseId: 'A1B2C3D4-E5F6-4789-ABCD-1234567890AB',
            sets: [{ reps: 8, weight: 135, unit: 'LB' }],
          },
        ],
      }),
    ).not.toBe(baselineHash);

    expect(
      hashCanonicalWorkoutRequest({
        ...BASE_PAYLOAD,
        exercises: [
          {
            exerciseId: 'A1B2C3D4-E5F6-4789-ABCD-1234567890AB',
            sets: [{ reps: 10, weight: 140, unit: 'LB' }],
          },
        ],
      }),
    ).not.toBe(baselineHash);

    expect(
      hashCanonicalWorkoutRequest({
        ...BASE_PAYLOAD,
        exercises: [
          {
            exerciseId: 'A1B2C3D4-E5F6-4789-ABCD-1234567890AB',
            sets: [{ reps: 10, weight: 135, unit: 'kg' }],
          },
        ],
      }),
    ).not.toBe(baselineHash);

    expect(
      hashCanonicalWorkoutRequest({
        ...BASE_PAYLOAD,
        exercises: [
          {
            exerciseId: 'b1b2c3d4-e5f6-4789-abcd-1234567890ab',
            sets: [{ reps: 10, weight: 135, unit: 'LB' }],
          },
        ],
      }),
    ).not.toBe(baselineHash);

    expect(
      hashCanonicalWorkoutRequest({
        ...BASE_PAYLOAD,
        workoutDate: '2026-12-21T09:00:00+07:00',
      }),
    ).not.toBe(baselineHash);
  });
});
