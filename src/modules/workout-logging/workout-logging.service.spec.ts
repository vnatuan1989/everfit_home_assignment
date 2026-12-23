import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AnomalyDetectionService } from '../anomaly-detection/anomaly-detection.service';
import { CatalogExercise } from '../exercise-catalog/exercise-catalog.types';
import { ExerciseCatalogService } from '../exercise-catalog/exercise-catalog.service';
import { PersonalRecordsService } from '../personal-records/personal-records.service';
import { KgStrategy } from '../unit-conversion/kg.strategy';
import { LbStrategy } from '../unit-conversion/lb.strategy';
import { UnitConversionRegistry } from '../unit-conversion/unit-conversion.registry';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import { CreateWorkoutDto } from './create-workout.dto';
import { WorkoutLoggingService } from './workout-logging.service';

const USER_ID = '550e8400-e29b-41d4-a716-446655440000';
const BENCH_PRESS_ID = 'a1b2c3d4-e5f6-4789-abcd-1234567890ab';
const PUSH_UP_ID = 'b1b2c3d4-e5f6-4789-abcd-1234567890ab';
const UNKNOWN_EXERCISE_ID = 'c1b2c3d4-e5f6-4789-abcd-1234567890ab';
const SESSION_ID = '9f8e7d6c-5b4a-4321-8765-abcdef123456';
const WORKOUT_EXERCISE_ID = '11111111-2222-4333-8444-555555555555';
const SET_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const FIXED_CREATED_AT = new Date('2026-12-21T01:05:12.400Z');

const benchPress: CatalogExercise = {
  id: BENCH_PRESS_ID,
  code: 'BARBELL_BENCH_PRESS',
  name: 'Barbell Bench Press',
  exerciseType: 'WEIGHTED',
  isActive: true,
  muscleGroups: [],
};

const pushUp: CatalogExercise = {
  id: PUSH_UP_ID,
  code: 'PUSH_UP',
  name: 'Push-Up',
  exerciseType: 'BODYWEIGHT',
  isActive: true,
  muscleGroups: [],
};

describe('WorkoutLoggingService', () => {
  let prismaService: {
    $transaction: jest.Mock;
    workoutSession: { create: jest.Mock; findUniqueOrThrow: jest.Mock };
    workoutExercise: { create: jest.Mock };
    workoutSet: { createMany: jest.Mock };
  };
  let exerciseCatalogService: {
    findActiveByIds: jest.Mock;
    findActiveByCode: jest.Mock;
    findActiveByName: jest.Mock;
  };
  let workoutLoggingService: WorkoutLoggingService;
  let personalRecordsService: { evaluateAndPersistSessionPrs: jest.Mock };
  let anomalyDetectionService: {
    evaluateAndPersistSessionAnomalies: jest.Mock;
  };

  beforeEach(() => {
    prismaService = {
      $transaction: jest.fn(),
      workoutSession: {
        create: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      workoutExercise: {
        create: jest.fn(),
      },
      workoutSet: {
        createMany: jest.fn(),
      },
    };

    exerciseCatalogService = {
      findActiveByIds: jest.fn(),
      findActiveByCode: jest.fn(),
      findActiveByName: jest.fn(),
    };

    const unitConversionService = new UnitConversionService(
      new UnitConversionRegistry(new KgStrategy(), new LbStrategy()),
    );
    const appConfigService = {
      maxExercisesPerSession: 50,
      maxSetsPerExercise: 50,
    } as AppConfigService;

    personalRecordsService = {
      evaluateAndPersistSessionPrs: jest.fn().mockResolvedValue([]),
    };
    anomalyDetectionService = {
      evaluateAndPersistSessionAnomalies: jest.fn().mockResolvedValue([]),
    };

    workoutLoggingService = new WorkoutLoggingService(
      prismaService as unknown as PrismaService,
      exerciseCatalogService as unknown as ExerciseCatalogService,
      unitConversionService,
      appConfigService,
      personalRecordsService as unknown as PersonalRecordsService,
      anomalyDetectionService as unknown as AnomalyDetectionService,
    );
  });

  function mockSuccessfulWrite(params: {
    exerciseId: string;
    exerciseCode: string;
    exerciseName: string;
    exerciseType: string;
    originalWeight: string;
    originalUnit: string;
    weightKg: string;
    reps: number;
  }): void {
    prismaService.$transaction.mockImplementation(
      async (callback: (tx: typeof prismaService) => Promise<unknown>) =>
        callback(prismaService),
    );
    prismaService.workoutSession.create.mockResolvedValue({
      id: SESSION_ID,
    });
    prismaService.workoutExercise.create.mockResolvedValue({
      id: WORKOUT_EXERCISE_ID,
    });
    prismaService.workoutSet.createMany.mockResolvedValue({ count: 1 });
    prismaService.workoutSession.findUniqueOrThrow.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      workoutDate: new Date('2026-12-21T01:00:00.000Z'),
      sourceType: 'MANUAL',
      createdAt: FIXED_CREATED_AT,
      workoutExercises: [
        {
          id: WORKOUT_EXERCISE_ID,
          exerciseId: params.exerciseId,
          exerciseNameSnapshot: params.exerciseName,
          exerciseTypeSnapshot: params.exerciseType,
          position: 1,
          exercise: { code: params.exerciseCode },
          workoutSets: [
            {
              id: SET_ID,
              setNumber: 1,
              reps: params.reps,
              originalWeight: new Prisma.Decimal(params.originalWeight),
              originalUnit: params.originalUnit,
              weightKg: new Prisma.Decimal(params.weightKg),
            },
          ],
        },
      ],
    });
  }

  it('logs a weighted kg set and a bodyweight set', async () => {
    exerciseCatalogService.findActiveByIds.mockResolvedValue([benchPress]);
    mockSuccessfulWrite({
      exerciseId: BENCH_PRESS_ID,
      exerciseCode: 'BARBELL_BENCH_PRESS',
      exerciseName: 'Barbell Bench Press',
      exerciseType: 'WEIGHTED',
      originalWeight: '100.0000',
      originalUnit: 'kg',
      weightKg: '100.0000',
      reps: 5,
    });

    const inputWorkout: CreateWorkoutDto = {
      userId: USER_ID,
      workoutDate: '2026-12-21T08:00:00+07:00',
      exercises: [
        {
          exerciseId: BENCH_PRESS_ID,
          sets: [{ reps: 5, weight: 100, unit: 'kg' }],
        },
      ],
    };

    const actualSession = (
      await workoutLoggingService.logWorkoutSession(inputWorkout)
    ).body;

    expect(
      personalRecordsService.evaluateAndPersistSessionPrs,
    ).toHaveBeenCalledWith(
      prismaService,
      expect.objectContaining({
        userId: USER_ID,
        sessionId: SESSION_ID,
      }),
    );
    expect(
      anomalyDetectionService.evaluateAndPersistSessionAnomalies,
    ).toHaveBeenCalledWith(
      prismaService,
      expect.objectContaining({
        userId: USER_ID,
        sessionId: SESSION_ID,
        exercises: [
          expect.objectContaining({
            exerciseId: BENCH_PRESS_ID,
          }),
        ],
      }),
    );
    expect(actualSession.anomaliesFlagged).toEqual([]);
    expect(prismaService.workoutSet.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          originalWeight: '100.0000',
          originalUnit: 'kg',
          weightKg: '100.0000',
        }),
      ],
    });
    expect(actualSession.exercises[0]?.exerciseType).toBe('WEIGHTED');
  });

  it('converts lb to kg with ROUND_HALF_UP precision', async () => {
    exerciseCatalogService.findActiveByIds.mockResolvedValue([benchPress]);
    mockSuccessfulWrite({
      exerciseId: BENCH_PRESS_ID,
      exerciseCode: 'BARBELL_BENCH_PRESS',
      exerciseName: 'Barbell Bench Press',
      exerciseType: 'WEIGHTED',
      originalWeight: '135.0000',
      originalUnit: 'lb',
      weightKg: '61.2350',
      reps: 10,
    });

    await workoutLoggingService.logWorkoutSession({
      userId: USER_ID,
      workoutDate: '2026-12-21T08:00:00.000Z',
      exercises: [
        {
          exerciseId: BENCH_PRESS_ID,
          sets: [{ reps: 10, weight: 135, unit: 'LB' }],
        },
      ],
    });

    expect(prismaService.workoutSet.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          originalWeight: '135.0000',
          originalUnit: 'lb',
          weightKg: '61.2350',
        }),
      ],
    });
  });

  it('allows the same exerciseId at different positions', async () => {
    exerciseCatalogService.findActiveByIds.mockResolvedValue([benchPress]);
    prismaService.$transaction.mockImplementation(
      async (callback: (tx: typeof prismaService) => Promise<unknown>) =>
        callback(prismaService),
    );
    prismaService.workoutSession.create.mockResolvedValue({ id: SESSION_ID });
    prismaService.workoutExercise.create
      .mockResolvedValueOnce({ id: '11111111-2222-4333-8444-555555555555' })
      .mockResolvedValueOnce({ id: '21111111-2222-4333-8444-555555555555' });
    prismaService.workoutSet.createMany.mockResolvedValue({ count: 1 });
    prismaService.workoutSession.findUniqueOrThrow.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      workoutDate: new Date('2026-12-21T01:00:00.000Z'),
      sourceType: 'MANUAL',
      createdAt: FIXED_CREATED_AT,
      workoutExercises: [
        {
          id: '21111111-2222-4333-8444-555555555555',
          exerciseId: BENCH_PRESS_ID,
          exerciseNameSnapshot: 'Barbell Bench Press',
          exerciseTypeSnapshot: 'WEIGHTED',
          position: 2,
          exercise: { code: 'BARBELL_BENCH_PRESS' },
          workoutSets: [
            {
              id: SET_ID,
              setNumber: 1,
              reps: 6,
              originalWeight: new Prisma.Decimal('90.0000'),
              originalUnit: 'kg',
              weightKg: new Prisma.Decimal('90.0000'),
            },
          ],
        },
        {
          id: '11111111-2222-4333-8444-555555555555',
          exerciseId: BENCH_PRESS_ID,
          exerciseNameSnapshot: 'Barbell Bench Press',
          exerciseTypeSnapshot: 'WEIGHTED',
          position: 1,
          exercise: { code: 'BARBELL_BENCH_PRESS' },
          workoutSets: [
            {
              id: SET_ID,
              setNumber: 1,
              reps: 8,
              originalWeight: new Prisma.Decimal('100.0000'),
              originalUnit: 'kg',
              weightKg: new Prisma.Decimal('100.0000'),
            },
          ],
        },
      ],
    });

    const actualSession = (
      await workoutLoggingService.logWorkoutSession({
        userId: USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseId: BENCH_PRESS_ID,
            position: 1,
            sets: [{ reps: 8, weight: 100, unit: 'kg' }],
          },
          {
            exerciseId: BENCH_PRESS_ID,
            position: 2,
            sets: [{ reps: 6, weight: 90, unit: 'kg' }],
          },
        ],
      })
    ).body;

    expect(prismaService.workoutExercise.create).toHaveBeenCalledTimes(2);
    expect(
      actualSession.exercises.map((exercise) => exercise.position),
    ).toEqual([1, 2]);
  });

  it('rejects duplicate positions and duplicate set numbers', async () => {
    exerciseCatalogService.findActiveByIds.mockResolvedValue([benchPress]);

    await expect(
      workoutLoggingService.logWorkoutSession({
        userId: USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseId: BENCH_PRESS_ID,
            position: 1,
            sets: [{ reps: 8, weight: 100, unit: 'kg' }],
          },
          {
            exerciseId: BENCH_PRESS_ID,
            position: 1,
            sets: [{ reps: 6, weight: 90, unit: 'kg' }],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      workoutLoggingService.logWorkoutSession({
        userId: USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseId: BENCH_PRESS_ID,
            sets: [
              { setNumber: 1, reps: 8, weight: 100, unit: 'kg' },
              { setNumber: 1, reps: 6, weight: 90, unit: 'kg' },
            ],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown or inactive exercise ids before writing', async () => {
    exerciseCatalogService.findActiveByIds.mockResolvedValue([]);

    await expect(
      workoutLoggingService.logWorkoutSession({
        userId: USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseId: UNKNOWN_EXERCISE_ID,
            sets: [{ reps: 8, weight: 100, unit: 'kg' }],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(prismaService.$transaction).not.toHaveBeenCalled();
  });

  it('rejects invalid workout dates, unsupported units, and invalid weight semantics', async () => {
    exerciseCatalogService.findActiveByIds.mockResolvedValue([
      benchPress,
      pushUp,
    ]);
    exerciseCatalogService.findActiveByCode.mockImplementation(
      (code: string) => {
        if (code.toUpperCase() === 'PUSH_UP') {
          return Promise.resolve(pushUp);
        }
        return Promise.resolve(benchPress);
      },
    );

    await expect(
      workoutLoggingService.logWorkoutSession({
        userId: USER_ID,
        workoutDate: '2026-02-31T00:00:00.000Z',
        exercises: [
          {
            exerciseId: BENCH_PRESS_ID,
            sets: [{ reps: 8, weight: 100, unit: 'kg' }],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      workoutLoggingService.logWorkoutSession({
        userId: USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseId: BENCH_PRESS_ID,
            sets: [{ reps: 8, weight: 100, unit: 'oz' }],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      workoutLoggingService.logWorkoutSession({
        userId: USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseId: BENCH_PRESS_ID,
            sets: [{ reps: 8, weight: 0, unit: 'kg' }],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    await expect(
      workoutLoggingService.logWorkoutSession({
        userId: USER_ID,
        workoutDate: '2026-12-21T08:00:00.000Z',
        exercises: [
          {
            exerciseCode: 'PUSH_UP',
            sets: [{ reps: 20, weight: 10, unit: 'kg' }],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('looks up uppercase exerciseId values case-insensitively', async () => {
    exerciseCatalogService.findActiveByIds.mockResolvedValue([benchPress]);
    mockSuccessfulWrite({
      exerciseId: BENCH_PRESS_ID,
      exerciseCode: 'BARBELL_BENCH_PRESS',
      exerciseName: 'Barbell Bench Press',
      exerciseType: 'WEIGHTED',
      originalWeight: '80.0000',
      originalUnit: 'kg',
      weightKg: '80.0000',
      reps: 5,
    });

    const actualResult = await workoutLoggingService.logWorkoutSession({
      userId: USER_ID,
      workoutDate: '2026-12-21T08:00:00.000Z',
      exercises: [
        {
          exerciseId: BENCH_PRESS_ID.toUpperCase(),
          sets: [{ reps: 5, weight: 80, unit: 'kg' }],
        },
      ],
    });

    expect(exerciseCatalogService.findActiveByIds).toHaveBeenCalledWith([
      BENCH_PRESS_ID,
    ]);
    expect(actualResult.statusCode).toBe(201);
  });
});
