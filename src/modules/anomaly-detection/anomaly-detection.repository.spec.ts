import { Prisma } from '@prisma/client';
import { AnomalyDetectionRepository } from './anomaly-detection.repository';

const USER_ID = '550e8400-e29b-41d4-a716-446655440001';
const SESSION_ID = '9f8e7d6c-5b4a-4321-8765-abcdef123456';
const BENCH_ID = 'a1b2c3d4-e5f6-4789-abcd-1234567890ab';
const SQUAT_ID = 'b2c3d4e5-f6a7-4890-bcde-2345678901bc';

describe('AnomalyDetectionRepository', () => {
  let queryRaw: jest.Mock;
  let repository: AnomalyDetectionRepository;
  let tx: Prisma.TransactionClient;

  beforeEach(() => {
    queryRaw = jest.fn();
    repository = new AnomalyDetectionRepository();
    tx = { $queryRaw: queryRaw } as unknown as Prisma.TransactionClient;
  });

  describe('findBaselineMaxWeightKgByExerciseId', () => {
    it('short-circuits on empty exerciseIds without querying', async () => {
      const baseline = await repository.findBaselineMaxWeightKgByExerciseId(
        tx,
        USER_ID,
        [],
        SESSION_ID,
      );

      expect(baseline.size).toBe(0);
      expect(queryRaw).not.toHaveBeenCalled();
    });

    it('deduplicates and lowercases exercise IDs before querying', async () => {
      queryRaw.mockResolvedValue([]);

      await repository.findBaselineMaxWeightKgByExerciseId(
        tx,
        USER_ID.toUpperCase(),
        [BENCH_ID.toUpperCase(), BENCH_ID, SQUAT_ID.toUpperCase()],
        SESSION_ID.toUpperCase(),
      );

      expect(queryRaw).toHaveBeenCalledTimes(1);
      const serializedQuery = serializeQueryRawCall(queryRaw.mock.calls[0]);
      expect(serializedQuery).toContain(USER_ID);
      expect(serializedQuery).toContain(SESSION_ID);
      expect(serializedQuery).toContain(BENCH_ID);
      expect(serializedQuery).toContain(SQUAT_ID);
      expect(serializedQuery).not.toContain(BENCH_ID.toUpperCase());
      expect(countOccurrences(serializedQuery, BENCH_ID)).toBe(1);
    });

    it('ignores null aggregates and formats Decimal values to 4 places', async () => {
      queryRaw.mockResolvedValue([
        {
          exerciseId: BENCH_ID.toUpperCase(),
          maxWeightKg: new Prisma.Decimal('100.5'),
        },
        {
          exerciseId: SQUAT_ID,
          maxWeightKg: null,
        },
      ]);

      const baseline = await repository.findBaselineMaxWeightKgByExerciseId(
        tx,
        USER_ID,
        [BENCH_ID, SQUAT_ID],
        SESSION_ID,
      );

      expect(baseline.get(BENCH_ID)).toBe('100.5000');
      expect(baseline.has(SQUAT_ID)).toBe(false);
      expect(baseline.size).toBe(1);
    });
  });

  describe('countRecentActiveSessions', () => {
    it('returns the numeric count from the query row', async () => {
      queryRaw.mockResolvedValue([{ count: 4 }]);

      await expect(
        repository.countRecentActiveSessions(tx, USER_ID, 3_600_000),
      ).resolves.toBe(4);
    });

    it('returns 0 when the query yields no rows', async () => {
      queryRaw.mockResolvedValue([]);

      await expect(
        repository.countRecentActiveSessions(tx, USER_ID, 3_600_000),
      ).resolves.toBe(0);
    });

    it('rejects non-positive or non-integer windowMs', async () => {
      await expect(
        repository.countRecentActiveSessions(tx, USER_ID, 0),
      ).rejects.toThrow('windowMs must be a positive integer');
      await expect(
        repository.countRecentActiveSessions(tx, USER_ID, -1),
      ).rejects.toThrow('windowMs must be a positive integer');
      await expect(
        repository.countRecentActiveSessions(tx, USER_ID, 1.5),
      ).rejects.toThrow('windowMs must be a positive integer');
      expect(queryRaw).not.toHaveBeenCalled();
    });
  });
});

function serializeQueryRawCall(call: unknown): string {
  return JSON.stringify(call, (_key, value: unknown) =>
    typeof value === 'bigint' ? value.toString() : value,
  );
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}
