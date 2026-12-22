import { Prisma } from '@prisma/client';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ExerciseCatalogService } from './exercise-catalog.service';

type ExerciseFindManyArgs = {
  where: Prisma.ExerciseWhereInput;
  take: number;
};

describe('ExerciseCatalogService', () => {
  const maxPageLimit = 100;
  let prismaService: {
    exercise: {
      findMany: jest.MockedFunction<
        (args: ExerciseFindManyArgs) => Promise<unknown[]>
      >;
      findFirst: jest.MockedFunction<(args: unknown) => Promise<unknown>>;
    };
    muscleGroup: {
      findMany: jest.MockedFunction<(args: unknown) => Promise<unknown[]>>;
    };
  };
  let exerciseCatalogService: ExerciseCatalogService;

  const benchPressRecord = {
    id: 'a1b2c3d4-e5f6-4789-abcd-1234567890ab',
    code: 'BARBELL_BENCH_PRESS',
    name: 'Barbell Bench Press',
    exerciseType: 'WEIGHTED',
    isActive: true,
    exerciseMuscleGroups: [
      {
        role: 'PRIMARY',
        muscleGroup: { code: 'CHEST', name: 'Chest' },
      },
      {
        role: 'SECONDARY',
        muscleGroup: { code: 'TRICEPS', name: 'Triceps' },
      },
    ],
  };

  beforeEach(() => {
    prismaService = {
      exercise: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      muscleGroup: {
        findMany: jest.fn(),
      },
    };

    const appConfigService = {
      maxPageLimit,
    } as AppConfigService;

    exerciseCatalogService = new ExerciseCatalogService(
      prismaService as unknown as PrismaService,
      appConfigService,
    );
  });

  it('searches active exercises with parameterized insensitive contains', async () => {
    prismaService.exercise.findMany.mockResolvedValue([benchPressRecord]);

    const actualExercises = await exerciseCatalogService.searchActive({
      search: "bench'; DROP TABLE exercises;--",
      muscleGroup: 'CHEST',
      exerciseType: 'WEIGHTED',
    });

    expect(prismaService.exercise.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          name: {
            contains: "bench'; DROP TABLE exercises;--",
            mode: 'insensitive',
          },
          exerciseType: 'WEIGHTED',
          exerciseMuscleGroups: {
            some: {
              muscleGroup: { code: 'CHEST', isActive: true },
            },
          },
        },
        take: maxPageLimit,
      }),
    );
    expect(actualExercises).toHaveLength(1);
    expect(actualExercises[0]?.code).toBe('BARBELL_BENCH_PRESS');
  });

  it('filters by muscle group UUID when the query value is a UUID', async () => {
    prismaService.exercise.findMany.mockResolvedValue([]);
    const muscleGroupId = 'b1b2c3d4-e5f6-4789-abcd-1234567890ab';

    await exerciseCatalogService.searchActive({ muscleGroup: muscleGroupId });

    const findManyArgs = prismaService.exercise.findMany.mock.calls[0]?.[0];
    expect(findManyArgs?.where.exerciseMuscleGroups).toEqual({
      some: {
        muscleGroup: { id: muscleGroupId, isActive: true },
      },
    });
  });

  it('returns an empty list when findActiveByIds receives no ids', async () => {
    const actualExercises = await exerciseCatalogService.findActiveByIds([]);

    expect(actualExercises).toEqual([]);
    expect(prismaService.exercise.findMany).not.toHaveBeenCalled();
  });

  it('loads every requested active id without maxPageLimit truncation', async () => {
    const requestedIds = Array.from({ length: 3 }, (_, index) => {
      const suffix = String(index + 1).padStart(12, '0');
      return `a1b2c3d4-e5f6-4789-abcd-${suffix}`;
    });
    prismaService.exercise.findMany.mockResolvedValue([benchPressRecord]);

    await exerciseCatalogService.findActiveByIds([
      ...requestedIds,
      requestedIds[0] ?? '',
      'not-a-uuid',
    ]);

    expect(prismaService.exercise.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: requestedIds },
          isActive: true,
        },
        take: requestedIds.length,
      }),
    );
  });

  it('looks up an active exercise by code', async () => {
    prismaService.exercise.findFirst.mockResolvedValue(benchPressRecord);

    const actualExercise = await exerciseCatalogService.findActiveByCode(
      ' barbell_bench_press ',
    );

    expect(prismaService.exercise.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          code: 'BARBELL_BENCH_PRESS',
          isActive: true,
        },
      }),
    );
    expect(actualExercise?.name).toBe('Barbell Bench Press');
  });

  it('lists active muscle groups with a bounded take', async () => {
    prismaService.muscleGroup.findMany.mockResolvedValue([
      {
        id: 'b1b2c3d4-e5f6-4789-abcd-1234567890ab',
        code: 'CHEST',
        name: 'Chest',
        isActive: true,
      },
    ]);

    const actualMuscleGroups =
      await exerciseCatalogService.listActiveMuscleGroups();

    expect(prismaService.muscleGroup.findMany).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      take: maxPageLimit,
    });
    expect(actualMuscleGroups[0]?.code).toBe('CHEST');
  });
});
