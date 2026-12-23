import { Prisma } from '@prisma/client';
import { PersonalRecordsRepository } from './personal-records.repository';
import { PersonalRecordsService } from './personal-records.service';
import {
  METRIC_ESTIMATED_1RM,
  METRIC_MAX_REPS,
  METRIC_MAX_SESSION_REPS,
  METRIC_MAX_SET_VOLUME,
  METRIC_MAX_WEIGHT,
} from './personal-records.constants';

const USER_ID = '550e8400-e29b-41d4-a716-446655440014';
const BENCH_ID = 'a1b2c3d4-e5f6-4789-abcd-1234567890ab';
const PUSH_UP_ID = 'b1b2c3d4-e5f6-4789-abcd-1234567890ab';
const DELETED_SESSION_ID = '9f8e7d6c-5b4a-4321-8765-abcdef123456';
const REMAINING_SESSION_ID = '8a7b6c5d-4e3f-4210-9876-fedcba654321';
const SET_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1';
const INVALIDATED_AT = new Date('2026-12-23T06:00:00.000Z');

describe('PersonalRecordsService rebuild', () => {
  let repository: {
    findSessionForSoftDelete: jest.Mock;
    lockPersonalRecordsForUpdate: jest.Mock;
    lockSessionForNoKeyUpdate: jest.Mock;
    findSessionExerciseIds: jest.Mock;
    invalidateHistoryForSession: jest.Mock;
    findActiveSessionsForExercise: jest.Mock;
    replaceSnapshot: jest.Mock;
    invalidateSnapshot: jest.Mock;
  };
  let service: PersonalRecordsService;
  const tx = {} as Prisma.TransactionClient;

  beforeEach(() => {
    repository = {
      findSessionForSoftDelete: jest.fn(),
      lockPersonalRecordsForUpdate: jest.fn(),
      lockSessionForNoKeyUpdate: jest.fn(),
      findSessionExerciseIds: jest.fn(),
      invalidateHistoryForSession: jest.fn(),
      findActiveSessionsForExercise: jest.fn(),
      replaceSnapshot: jest.fn(),
      invalidateSnapshot: jest.fn(),
    };
    service = new PersonalRecordsService(
      repository as unknown as PersonalRecordsRepository,
    );
  });

  it('rebuilds a weighted snapshot from the remaining active session', async () => {
    repository.lockPersonalRecordsForUpdate.mockResolvedValue([
      {
        id: '11111111-2222-4333-8444-555555555555',
        exerciseId: BENCH_ID,
        metricType: METRIC_MAX_WEIGHT,
        sourceSessionId: DELETED_SESSION_ID,
        isActive: true,
      },
    ]);
    repository.findActiveSessionsForExercise.mockResolvedValue([
      {
        id: REMAINING_SESSION_ID,
        workoutDate: new Date('2026-12-20T01:00:00.000Z'),
        workoutExercises: [
          {
            exerciseId: BENCH_ID,
            exerciseTypeSnapshot: 'WEIGHTED',
            workoutSets: [
              {
                id: SET_ID,
                reps: 8,
                weightKg: { toFixed: () => '95.0000' },
              },
            ],
          },
        ],
      },
    ]);

    const result = await service.rebuildPrsAfterSessionDelete(tx, {
      userId: USER_ID,
      sessionId: DELETED_SESSION_ID,
      exerciseIds: [BENCH_ID],
      invalidatedAt: INVALIDATED_AT,
    });

    expect(repository.lockPersonalRecordsForUpdate).toHaveBeenCalledWith(
      tx,
      USER_ID,
      [BENCH_ID],
    );
    expect(repository.invalidateHistoryForSession).toHaveBeenCalledWith(
      tx,
      USER_ID,
      DELETED_SESSION_ID,
      INVALIDATED_AT,
      'SOURCE_SESSION_SOFT_DELETED',
    );
    expect(repository.replaceSnapshot).toHaveBeenCalled();
    expect(result).toEqual([
      {
        exerciseId: BENCH_ID,
        metricType: METRIC_MAX_WEIGHT,
        status: 'RECOMPUTED',
        newBestValueKg: 95,
      },
    ]);
  });

  it('invalidates bodyweight snapshots when no remaining session exists', async () => {
    repository.lockPersonalRecordsForUpdate.mockResolvedValue([
      {
        id: '11111111-2222-4333-8444-555555555556',
        exerciseId: PUSH_UP_ID,
        metricType: METRIC_MAX_REPS,
        sourceSessionId: DELETED_SESSION_ID,
        isActive: true,
      },
      {
        id: '11111111-2222-4333-8444-555555555557',
        exerciseId: PUSH_UP_ID,
        metricType: METRIC_MAX_SESSION_REPS,
        sourceSessionId: DELETED_SESSION_ID,
        isActive: true,
      },
    ]);
    repository.findActiveSessionsForExercise.mockResolvedValue([]);

    const result = await service.rebuildPrsAfterSessionDelete(tx, {
      userId: USER_ID,
      sessionId: DELETED_SESSION_ID,
      exerciseIds: [PUSH_UP_ID],
      invalidatedAt: INVALIDATED_AT,
    });

    expect(repository.invalidateSnapshot).toHaveBeenCalledTimes(2);
    expect(result.every((record) => record.status === 'INVALIDATED')).toBe(
      true,
    );
  });

  it('skips snapshots that were not sourced from the deleted session', async () => {
    repository.lockPersonalRecordsForUpdate.mockResolvedValue([
      {
        id: '11111111-2222-4333-8444-555555555558',
        exerciseId: BENCH_ID,
        metricType: METRIC_MAX_WEIGHT,
        sourceSessionId: REMAINING_SESSION_ID,
        isActive: true,
      },
    ]);

    const result = await service.rebuildPrsAfterSessionDelete(tx, {
      userId: USER_ID,
      sessionId: DELETED_SESSION_ID,
      exerciseIds: [BENCH_ID],
      invalidatedAt: INVALIDATED_AT,
    });

    expect(repository.findActiveSessionsForExercise).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });

  it('queries remaining sessions once per exercise when rebuilding multiple weighted metrics', async () => {
    repository.lockPersonalRecordsForUpdate.mockResolvedValue([
      {
        id: '11111111-2222-4333-8444-555555555559',
        exerciseId: BENCH_ID,
        metricType: METRIC_MAX_WEIGHT,
        sourceSessionId: DELETED_SESSION_ID,
        isActive: true,
      },
      {
        id: '11111111-2222-4333-8444-555555555560',
        exerciseId: BENCH_ID,
        metricType: METRIC_MAX_SET_VOLUME,
        sourceSessionId: DELETED_SESSION_ID,
        isActive: true,
      },
      {
        id: '11111111-2222-4333-8444-555555555561',
        exerciseId: BENCH_ID,
        metricType: METRIC_ESTIMATED_1RM,
        sourceSessionId: DELETED_SESSION_ID,
        isActive: true,
      },
    ]);
    repository.findActiveSessionsForExercise.mockResolvedValue([
      {
        id: REMAINING_SESSION_ID,
        workoutDate: new Date('2026-12-20T01:00:00.000Z'),
        workoutExercises: [
          {
            exerciseId: BENCH_ID,
            exerciseTypeSnapshot: 'WEIGHTED',
            workoutSets: [
              {
                id: SET_ID,
                reps: 8,
                weightKg: { toFixed: () => '95.0000' },
              },
            ],
          },
        ],
      },
    ]);

    await service.rebuildPrsAfterSessionDelete(tx, {
      userId: USER_ID,
      sessionId: DELETED_SESSION_ID,
      exerciseIds: [BENCH_ID],
      invalidatedAt: INVALIDATED_AT,
    });

    expect(repository.findActiveSessionsForExercise).toHaveBeenCalledTimes(1);
    expect(repository.invalidateHistoryForSession).toHaveBeenCalledWith(
      tx,
      USER_ID,
      DELETED_SESSION_ID,
      INVALIDATED_AT,
      'SOURCE_SESSION_SOFT_DELETED',
    );
  });

  it('rebuilds when invoked with an uppercase sessionId', async () => {
    repository.lockPersonalRecordsForUpdate.mockResolvedValue([
      {
        id: '11111111-2222-4333-8444-555555555562',
        exerciseId: BENCH_ID,
        metricType: METRIC_MAX_WEIGHT,
        sourceSessionId: DELETED_SESSION_ID,
        isActive: true,
      },
    ]);
    repository.findActiveSessionsForExercise.mockResolvedValue([
      {
        id: REMAINING_SESSION_ID,
        workoutDate: new Date('2026-12-20T01:00:00.000Z'),
        workoutExercises: [
          {
            exerciseId: BENCH_ID,
            exerciseTypeSnapshot: 'WEIGHTED',
            workoutSets: [
              {
                id: SET_ID,
                reps: 8,
                weightKg: { toFixed: () => '95.0000' },
              },
            ],
          },
        ],
      },
    ]);

    const result = await service.rebuildPrsAfterSessionDelete(tx, {
      userId: USER_ID.toUpperCase(),
      sessionId: DELETED_SESSION_ID.toUpperCase(),
      exerciseIds: [BENCH_ID],
      invalidatedAt: INVALIDATED_AT,
    });

    expect(repository.lockPersonalRecordsForUpdate).toHaveBeenCalledWith(
      tx,
      USER_ID,
      [BENCH_ID],
    );
    expect(repository.invalidateHistoryForSession).toHaveBeenCalledWith(
      tx,
      USER_ID,
      DELETED_SESSION_ID,
      INVALIDATED_AT,
      'SOURCE_SESSION_SOFT_DELETED',
    );
    expect(result).toEqual([
      {
        exerciseId: BENCH_ID,
        metricType: METRIC_MAX_WEIGHT,
        status: 'RECOMPUTED',
        newBestValueKg: 95,
      },
    ]);
  });

  it('reads session metadata without locking and lowercases the session id', async () => {
    repository.findSessionForSoftDelete.mockResolvedValue({
      id: DELETED_SESSION_ID,
      userId: USER_ID,
      deletedAt: null,
    });

    await service.findSessionForSoftDelete(
      tx,
      DELETED_SESSION_ID.toUpperCase(),
    );

    expect(repository.findSessionForSoftDelete).toHaveBeenCalledWith(
      tx,
      DELETED_SESSION_ID,
    );
  });

  it('locks personal records in repository order after normalizing ids', async () => {
    repository.lockPersonalRecordsForUpdate.mockResolvedValue([]);

    await service.lockPersonalRecordsForSoftDelete(tx, USER_ID.toUpperCase(), [
      PUSH_UP_ID,
      BENCH_ID,
      PUSH_UP_ID,
    ]);

    expect(repository.lockPersonalRecordsForUpdate).toHaveBeenCalledWith(
      tx,
      USER_ID,
      [BENCH_ID, PUSH_UP_ID],
    );
  });

  it('locks the workout session with FOR NO KEY UPDATE semantics', async () => {
    repository.lockSessionForNoKeyUpdate.mockResolvedValue({
      id: DELETED_SESSION_ID,
      userId: USER_ID,
      deletedAt: null,
    });

    await service.lockSessionForSoftDelete(
      tx,
      DELETED_SESSION_ID.toUpperCase(),
    );

    expect(repository.lockSessionForNoKeyUpdate).toHaveBeenCalledWith(
      tx,
      DELETED_SESSION_ID,
    );
  });
});
