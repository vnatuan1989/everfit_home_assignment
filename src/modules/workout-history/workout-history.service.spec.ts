import { BadRequestException } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { KgStrategy } from '../unit-conversion/kg.strategy';
import { LbStrategy } from '../unit-conversion/lb.strategy';
import { UnitConversionRegistry } from '../unit-conversion/unit-conversion.registry';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import { WorkoutHistoryService } from './workout-history.service';

const USER_ID = '550e8400-e29b-41d4-a716-446655440077';
const SESSION_ONE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SESSION_TWO_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const SESSION_THREE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

describe('WorkoutHistoryService', () => {
  let prismaService: {
    $queryRaw: jest.Mock;
    workoutExercise: { findMany: jest.Mock };
    workoutSet: { findMany: jest.Mock };
  };
  let workoutHistoryService: WorkoutHistoryService;

  beforeEach(() => {
    prismaService = {
      $queryRaw: jest.fn(),
      workoutExercise: { findMany: jest.fn() },
      workoutSet: { findMany: jest.fn() },
    };

    const appConfigService = {
      defaultPageLimit: 20,
      maxPageLimit: 100,
    } as AppConfigService;

    workoutHistoryService = new WorkoutHistoryService(
      prismaService as unknown as PrismaService,
      new UnitConversionService(
        new UnitConversionRegistry(new KgStrategy(), new LbStrategy()),
      ),
      appConfigService,
    );
  });

  it('batch-loads exercises and sets once for the paginated page', async () => {
    prismaService.$queryRaw.mockResolvedValue([
      {
        id: SESSION_THREE_ID,
        workoutDate: new Date('2026-12-21T03:00:00.000Z'),
        sourceType: 'MANUAL',
      },
      {
        id: SESSION_TWO_ID,
        workoutDate: new Date('2026-12-21T02:00:00.000Z'),
        sourceType: 'MANUAL',
      },
      {
        id: SESSION_ONE_ID,
        workoutDate: new Date('2026-12-21T01:00:00.000Z'),
        sourceType: 'MANUAL',
      },
    ]);
    prismaService.workoutExercise.findMany.mockResolvedValue([
      {
        id: 'exercise-3',
        workoutSessionId: SESSION_THREE_ID,
        exerciseId: 'catalog-1',
        exerciseNameSnapshot: 'Barbell Bench Press',
        exerciseTypeSnapshot: 'WEIGHTED',
        position: 1,
      },
      {
        id: 'exercise-2',
        workoutSessionId: SESSION_TWO_ID,
        exerciseId: 'catalog-1',
        exerciseNameSnapshot: 'Barbell Bench Press',
        exerciseTypeSnapshot: 'WEIGHTED',
        position: 1,
      },
    ]);
    prismaService.workoutSet.findMany.mockResolvedValue([
      {
        workoutExerciseId: 'exercise-3',
        workoutSessionId: SESSION_THREE_ID,
        setNumber: 1,
        reps: 8,
        originalWeight: { toString: () => '100.0000' },
        originalUnit: 'kg',
        weightKg: { toString: () => '100.0000' },
      },
      {
        workoutExerciseId: 'exercise-2',
        workoutSessionId: SESSION_TWO_ID,
        setNumber: 1,
        reps: 8,
        originalWeight: { toString: () => '100.0000' },
        originalUnit: 'kg',
        weightKg: { toString: () => '100.0000' },
      },
    ]);

    const result = await workoutHistoryService.findHistory(USER_ID, {
      limit: 2,
      unit: 'lb',
    });

    expect(prismaService.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prismaService.workoutExercise.findMany).toHaveBeenCalledTimes(1);
    expect(prismaService.workoutSet.findMany).toHaveBeenCalledTimes(1);
    expect(result.data).toHaveLength(2);
    expect(result.pagination.hasMore).toBe(true);
    expect(result.pagination.nextCursor).toEqual(expect.any(String));
    expect(result.data[0]?.exercises[0]?.sets[0]?.weight).toBe(220.46);
    expect(result.data[0]?.exercises[0]?.sets[0]?.originalUnit).toBe('kg');
  });

  it('rejects an inverted date range and an unsupported display unit', async () => {
    await expect(
      workoutHistoryService.findHistory(USER_ID, {
        fromDate: '2026-12-22',
        toDate: '2026-12-21',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      workoutHistoryService.findHistory(USER_ID, {
        unit: 'oz',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prismaService.$queryRaw).not.toHaveBeenCalled();
  });
});
