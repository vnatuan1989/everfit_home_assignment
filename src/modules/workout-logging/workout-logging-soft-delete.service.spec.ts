import { NotFoundException } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AnomalyDetectionService } from '../anomaly-detection/anomaly-detection.service';
import { ExerciseCatalogService } from '../exercise-catalog/exercise-catalog.service';
import { PersonalRecordsService } from '../personal-records/personal-records.service';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import { WorkoutLoggingService } from './workout-logging.service';

const SESSION_ID = '9f8e7d6c-5b4a-4321-8765-abcdef123456';
const USER_ID = '550e8400-e29b-41d4-a716-446655440014';
const EXERCISE_B = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const EXERCISE_A = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

describe('WorkoutLoggingService soft delete', () => {
  let prismaService: { $transaction: jest.Mock };
  let personalRecordsService: {
    findSessionForSoftDelete: jest.Mock;
    findSessionExerciseIds: jest.Mock;
    lockPersonalRecordsForSoftDelete: jest.Mock;
    lockSessionForSoftDelete: jest.Mock;
    softDeleteSession: jest.Mock;
    rebuildPrsAfterSessionDelete: jest.Mock;
  };
  let workoutLoggingService: WorkoutLoggingService;

  beforeEach(() => {
    prismaService = {
      $transaction: jest.fn(
        async (callback: (tx: unknown) => Promise<unknown>) => callback({}),
      ),
    };
    personalRecordsService = {
      findSessionForSoftDelete: jest.fn(),
      findSessionExerciseIds: jest.fn(),
      lockPersonalRecordsForSoftDelete: jest.fn(),
      lockSessionForSoftDelete: jest.fn(),
      softDeleteSession: jest.fn(),
      rebuildPrsAfterSessionDelete: jest.fn().mockResolvedValue([]),
    };

    workoutLoggingService = new WorkoutLoggingService(
      prismaService as unknown as PrismaService,
      {} as ExerciseCatalogService,
      {} as UnitConversionService,
      {} as AppConfigService,
      personalRecordsService as unknown as PersonalRecordsService,
      {} as AnomalyDetectionService,
    );
  });

  it('returns 404 when the session is missing', async () => {
    personalRecordsService.findSessionForSoftDelete.mockResolvedValue(null);

    await expect(
      workoutLoggingService.softDeleteWorkoutSession(SESSION_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      personalRecordsService.lockPersonalRecordsForSoftDelete,
    ).not.toHaveBeenCalled();
    expect(
      personalRecordsService.lockSessionForSoftDelete,
    ).not.toHaveBeenCalled();
  });

  it('returns 404 when the session is already soft-deleted', async () => {
    personalRecordsService.findSessionForSoftDelete.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      deletedAt: new Date('2026-12-23T06:00:00.000Z'),
    });

    await expect(
      workoutLoggingService.softDeleteWorkoutSession(SESSION_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      personalRecordsService.lockPersonalRecordsForSoftDelete,
    ).not.toHaveBeenCalled();
  });

  it('returns 404 when the session is deleted after the row lock is acquired', async () => {
    personalRecordsService.findSessionForSoftDelete.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      deletedAt: null,
    });
    personalRecordsService.findSessionExerciseIds.mockResolvedValue([
      EXERCISE_A,
    ]);
    personalRecordsService.lockSessionForSoftDelete.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      deletedAt: new Date('2026-12-23T06:00:00.000Z'),
    });

    await expect(
      workoutLoggingService.softDeleteWorkoutSession(SESSION_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(personalRecordsService.softDeleteSession).not.toHaveBeenCalled();
    expect(
      personalRecordsService.rebuildPrsAfterSessionDelete,
    ).not.toHaveBeenCalled();
  });

  it('locks personal records before locking the workout session', async () => {
    const callOrder: string[] = [];
    personalRecordsService.findSessionForSoftDelete.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      deletedAt: null,
    });
    personalRecordsService.findSessionExerciseIds.mockResolvedValue([
      EXERCISE_B,
      EXERCISE_A,
    ]);
    personalRecordsService.lockPersonalRecordsForSoftDelete.mockImplementation(
      () => {
        callOrder.push('personal_records');
        return Promise.resolve();
      },
    );
    personalRecordsService.lockSessionForSoftDelete.mockImplementation(() => {
      callOrder.push('workout_sessions');
      return Promise.resolve({
        id: SESSION_ID,
        userId: USER_ID,
        deletedAt: null,
      });
    });

    await workoutLoggingService.softDeleteWorkoutSession(SESSION_ID);

    expect(callOrder).toEqual(['personal_records', 'workout_sessions']);
    expect(
      personalRecordsService.lockPersonalRecordsForSoftDelete,
    ).toHaveBeenCalledWith({}, USER_ID, [EXERCISE_A, EXERCISE_B]);
  });

  it('rebuilds personal records with exercise IDs sorted ascending', async () => {
    personalRecordsService.findSessionForSoftDelete.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      deletedAt: null,
    });
    personalRecordsService.findSessionExerciseIds.mockResolvedValue([
      EXERCISE_B,
      EXERCISE_A,
    ]);
    personalRecordsService.lockSessionForSoftDelete.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      deletedAt: null,
    });

    await workoutLoggingService.softDeleteWorkoutSession(SESSION_ID, {
      deletionReason: 'Logged wrong weight by mistake',
    });

    expect(
      personalRecordsService.rebuildPrsAfterSessionDelete,
    ).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        userId: USER_ID,
        sessionId: SESSION_ID,
        exerciseIds: [EXERCISE_A, EXERCISE_B],
      }),
    );
  });
});
