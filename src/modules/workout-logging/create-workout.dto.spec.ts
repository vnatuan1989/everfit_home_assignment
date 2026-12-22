import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateWorkoutDto } from './create-workout.dto';

const VALID_USER_ID = '550e8400-e29b-41d4-a716-446655440000';

function buildValidPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    userId: VALID_USER_ID,
    workoutDate: '2026-12-21T08:00:00+07:00',
    sourceType: 'MANUAL',
    exercises: [
      {
        exerciseCode: 'BARBELL_BENCH_PRESS',
        sets: [{ reps: 10, weight: 135, unit: 'lb' }],
      },
    ],
    ...overrides,
  };
}

async function validatePayload(
  payload: Record<string, unknown>,
): Promise<string[]> {
  const dto = plainToInstance(CreateWorkoutDto, payload);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  return errors.flatMap((error) => collectErrorMessages(error));
}

function collectErrorMessages(error: {
  constraints?: Record<string, string>;
  children?: Array<{
    constraints?: Record<string, string>;
    children?: unknown[];
  }>;
}): string[] {
  const current = error.constraints ? Object.values(error.constraints) : [];
  const nested = (error.children ?? []).flatMap((child) =>
    collectErrorMessages(
      child as {
        constraints?: Record<string, string>;
        children?: Array<{
          constraints?: Record<string, string>;
          children?: unknown[];
        }>;
      },
    ),
  );
  return [...current, ...nested];
}

describe('CreateWorkoutDto', () => {
  it('accepts a valid workout payload', async () => {
    const actualErrors = await validatePayload(buildValidPayload());

    expect(actualErrors).toEqual([]);
  });

  it('rejects invalid userId, NaN, Infinity, negative, and non-numeric weights', async () => {
    await expect(
      validatePayload(buildValidPayload({ userId: 'not-a-uuid' })),
    ).resolves.not.toEqual([]);

    for (const weight of [Number.NaN, Number.POSITIVE_INFINITY, -1, '135']) {
      const actualErrors = await validatePayload(
        buildValidPayload({
          exercises: [
            {
              exerciseCode: 'BARBELL_BENCH_PRESS',
              sets: [{ reps: 10, weight, unit: 'lb' }],
            },
          ],
        }),
      );
      expect(actualErrors.length).toBeGreaterThan(0);
    }
  });

  it('rejects empty exercises, empty sets, and oversized arrays', async () => {
    await expect(
      validatePayload(buildValidPayload({ exercises: [] })),
    ).resolves.not.toEqual([]);

    await expect(
      validatePayload(
        buildValidPayload({
          exercises: [{ exerciseCode: 'BARBELL_BENCH_PRESS', sets: [] }],
        }),
      ),
    ).resolves.not.toEqual([]);

    const oversizedExercises = Array.from({ length: 51 }, () => ({
      exerciseCode: 'BARBELL_BENCH_PRESS',
      sets: [{ reps: 10, weight: 100, unit: 'kg' }],
    }));
    await expect(
      validatePayload(buildValidPayload({ exercises: oversizedExercises })),
    ).resolves.not.toEqual([]);

    const oversizedSets = Array.from({ length: 51 }, (_, index) => ({
      setNumber: index + 1,
      reps: 5,
      weight: 100,
      unit: 'kg',
    }));
    await expect(
      validatePayload(
        buildValidPayload({
          exercises: [
            { exerciseCode: 'BARBELL_BENCH_PRESS', sets: oversizedSets },
          ],
        }),
      ),
    ).resolves.not.toEqual([]);
  });

  it('rejects unknown JSON properties', async () => {
    const actualErrors = await validatePayload(
      buildValidPayload({ unexpectedField: true }),
    );

    expect(actualErrors.length).toBeGreaterThan(0);
  });
});
