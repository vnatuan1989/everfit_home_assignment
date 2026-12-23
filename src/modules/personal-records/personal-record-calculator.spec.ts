import Decimal from 'decimal.js';
import {
  calculateBestCandidateForMetric,
  calculateEstimatedOneRepMax,
  calculateSessionPersonalRecordCandidates,
  calculateSetVolume,
  isBetterPersonalRecord,
  selectBestPersonalRecordCandidate,
} from './personal-record-calculator';
import {
  METRIC_ESTIMATED_1RM,
  METRIC_MAX_REPS,
  METRIC_MAX_SESSION_REPS,
  METRIC_MAX_SET_VOLUME,
  METRIC_MAX_WEIGHT,
} from './personal-records.constants';
import { PersonalRecordCandidate } from './personal-records.types';

const SESSION_ID = '9f8e7d6c-5b4a-4321-8765-abcdef123456';
const USER_ID = '550e8400-e29b-41d4-a716-446655440022';
const BENCH_ID = 'a1b2c3d4-e5f6-4789-abcd-1234567890ab';
const PUSH_UP_ID = 'b1b2c3d4-e5f6-4789-abcd-1234567890ab';
const SET_LOW_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1';
const SET_HIGH_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2';
const WORKOUT_DATE = new Date('2026-12-21T01:00:00.000Z');

describe('personal-record-calculator', () => {
  it('creates first WEIGHTED metrics from the best eligible sets', () => {
    const candidates = calculateSessionPersonalRecordCandidates({
      userId: USER_ID,
      sessionId: SESSION_ID,
      workoutDate: WORKOUT_DATE,
      exercises: [
        {
          exerciseId: BENCH_ID,
          exerciseType: 'WEIGHTED',
          sets: [
            { setId: SET_LOW_ID, reps: 10, weightKg: '100.0000' },
            { setId: SET_HIGH_ID, reps: 5, weightKg: '110.0000' },
          ],
        },
      ],
    });

    expect(findMetric(candidates, METRIC_MAX_WEIGHT)).toMatchObject({
      value: '110.0000',
      sourceSetId: SET_HIGH_ID,
      unit: 'KG',
    });
    expect(findMetric(candidates, METRIC_MAX_SET_VOLUME)?.value).toBe(
      '1000.0000',
    );
    expect(findMetric(candidates, METRIC_ESTIMATED_1RM)).toMatchObject({
      value: calculateEstimatedOneRepMax(new Decimal('100.0000'), 10).toFixed(
        4,
      ),
      sourceSetId: SET_LOW_ID,
    });
  });

  it('creates first BODYWEIGHT MAX_REPS and MAX_SESSION_REPS', () => {
    const candidates = calculateSessionPersonalRecordCandidates({
      userId: USER_ID,
      sessionId: SESSION_ID,
      workoutDate: WORKOUT_DATE,
      exercises: [
        {
          exerciseId: PUSH_UP_ID,
          exerciseType: 'BODYWEIGHT',
          sets: [
            { setId: SET_LOW_ID, reps: 25, weightKg: '0.0000' },
            { setId: SET_HIGH_ID, reps: 20, weightKg: '0.0000' },
          ],
        },
      ],
    });

    expect(findMetric(candidates, METRIC_MAX_REPS)).toMatchObject({
      value: '25.0000',
      sourceSetId: SET_LOW_ID,
      unit: 'REPS',
    });
    expect(findMetric(candidates, METRIC_MAX_SESSION_REPS)).toMatchObject({
      value: '45.0000',
      sourceSetId: null,
      unit: 'REPS',
    });
    expect(findMetric(candidates, METRIC_MAX_WEIGHT)).toBeUndefined();
  });

  it('treats a strictly heavier decimal weight as better and equal weights as ties', () => {
    expect(
      isBetterPersonalRecord(
        buildCandidate({ value: '100.0001' }),
        buildCandidate({ value: '100.0000' }),
      ),
    ).toBe(true);
    expect(
      isBetterPersonalRecord(
        buildCandidate({ value: '100.0000' }),
        buildCandidate({ value: '100.0000' }),
      ),
    ).toBe(false);
    expect(
      isBetterPersonalRecord(
        buildCandidate({ value: '99.9999' }),
        buildCandidate({ value: '100.0000' }),
      ),
    ).toBe(false);
  });

  it('breaks equal-value ties by earlier workoutDate then source UUID', () => {
    const earlier = buildCandidate({
      achievedAt: new Date('2026-12-20T01:00:00.000Z'),
      sourceSetId: SET_HIGH_ID,
    });
    const later = buildCandidate({
      achievedAt: new Date('2026-12-21T01:00:00.000Z'),
      sourceSetId: SET_LOW_ID,
    });
    expect(isBetterPersonalRecord(earlier, later)).toBe(true);
    expect(isBetterPersonalRecord(later, earlier)).toBe(false);

    const smallerUuid = buildCandidate({ sourceSetId: SET_LOW_ID });
    const largerUuid = buildCandidate({ sourceSetId: SET_HIGH_ID });
    expect(isBetterPersonalRecord(smallerUuid, largerUuid)).toBe(true);
  });

  it('sums MAX_SESSION_REPS across duplicate exercise positions and picks the best set', () => {
    const candidates = calculateSessionPersonalRecordCandidates({
      userId: USER_ID,
      sessionId: SESSION_ID,
      workoutDate: WORKOUT_DATE,
      exercises: [
        {
          exerciseId: PUSH_UP_ID,
          exerciseType: 'BODYWEIGHT',
          sets: [{ setId: SET_HIGH_ID, reps: 12, weightKg: '0.0000' }],
        },
        {
          exerciseId: PUSH_UP_ID,
          exerciseType: 'BODYWEIGHT',
          sets: [{ setId: SET_LOW_ID, reps: 18, weightKg: '0.0000' }],
        },
      ],
    });

    expect(findMetric(candidates, METRIC_MAX_REPS)).toMatchObject({
      value: '18.0000',
      sourceSetId: SET_LOW_ID,
    });
    expect(findMetric(candidates, METRIC_MAX_SESSION_REPS)?.value).toBe(
      '30.0000',
    );
  });

  it('returns no candidates when a session has no exercises', () => {
    expect(
      calculateSessionPersonalRecordCandidates({
        userId: USER_ID,
        sessionId: SESSION_ID,
        workoutDate: WORKOUT_DATE,
        exercises: [],
      }),
    ).toEqual([]);
  });

  it('selects rebuild candidates with value, achievedAt, and source UUID tie-break', () => {
    const laterHigher = buildCandidate({
      value: '110.0000',
      achievedAt: new Date('2026-12-22T01:00:00.000Z'),
      sourceSetId: SET_HIGH_ID,
    });
    const earlierLower = buildCandidate({
      value: '100.0000',
      achievedAt: WORKOUT_DATE,
      sourceSetId: SET_LOW_ID,
    });
    const tiedEarlier = buildCandidate({
      value: '110.0000',
      achievedAt: WORKOUT_DATE,
      sourceSetId: SET_LOW_ID,
    });
    const tiedLater = buildCandidate({
      value: '110.0000',
      achievedAt: new Date('2026-12-22T01:00:00.000Z'),
      sourceSetId: SET_HIGH_ID,
    });

    expect(
      selectBestPersonalRecordCandidate([earlierLower, laterHigher])?.value,
    ).toBe('110.0000');
    expect(
      selectBestPersonalRecordCandidate([tiedLater, tiedEarlier])?.sourceSetId,
    ).toBe(SET_LOW_ID);
  });

  it('rebuilds WEIGHTED and BODYWEIGHT metrics across remaining sessions', () => {
    const firstSession = {
      userId: USER_ID,
      sessionId: SESSION_ID,
      workoutDate: WORKOUT_DATE,
      exercises: [
        {
          exerciseId: BENCH_ID,
          exerciseType: 'WEIGHTED' as const,
          sets: [{ setId: SET_LOW_ID, reps: 10, weightKg: '100.0000' }],
        },
      ],
    };
    const secondSession = {
      userId: USER_ID,
      sessionId: '8a7b6c5d-4e3f-4210-9876-fedcba654321',
      workoutDate: new Date('2026-12-22T01:00:00.000Z'),
      exercises: [
        {
          exerciseId: BENCH_ID,
          exerciseType: 'WEIGHTED' as const,
          sets: [{ setId: SET_HIGH_ID, reps: 5, weightKg: '90.0000' }],
        },
      ],
    };

    expect(
      calculateBestCandidateForMetric(
        [firstSession, secondSession],
        BENCH_ID,
        METRIC_MAX_WEIGHT,
      )?.value,
    ).toBe('100.0000');
    expect(
      calculateBestCandidateForMetric(
        [firstSession, secondSession],
        BENCH_ID,
        METRIC_MAX_SET_VOLUME,
      )?.value,
    ).toBe('1000.0000');
    expect(
      calculateBestCandidateForMetric(
        [firstSession, secondSession],
        BENCH_ID,
        METRIC_ESTIMATED_1RM,
      )?.sourceSessionId,
    ).toBe(SESSION_ID);

    const bodyweightSessions = [
      {
        userId: USER_ID,
        sessionId: SESSION_ID,
        workoutDate: WORKOUT_DATE,
        exercises: [
          {
            exerciseId: PUSH_UP_ID,
            exerciseType: 'BODYWEIGHT' as const,
            sets: [
              { setId: SET_LOW_ID, reps: 12, weightKg: '0.0000' },
              { setId: SET_HIGH_ID, reps: 8, weightKg: '0.0000' },
            ],
          },
          {
            exerciseId: PUSH_UP_ID,
            exerciseType: 'BODYWEIGHT' as const,
            sets: [
              {
                setId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee3',
                reps: 10,
                weightKg: '0.0000',
              },
            ],
          },
        ],
      },
    ];

    expect(
      calculateBestCandidateForMetric(
        bodyweightSessions,
        PUSH_UP_ID,
        METRIC_MAX_REPS,
      )?.value,
    ).toBe('12.0000');
    expect(
      calculateBestCandidateForMetric(
        bodyweightSessions,
        PUSH_UP_ID,
        METRIC_MAX_SESSION_REPS,
      )?.value,
    ).toBe('30.0000');
  });

  it('computes set volume with decimal.js precision', () => {
    expect(calculateSetVolume(new Decimal('61.2350'), 10).toFixed(4)).toBe(
      '612.3500',
    );
  });
});

function findMetric(
  candidates: PersonalRecordCandidate[],
  metricType: PersonalRecordCandidate['metricType'],
): PersonalRecordCandidate | undefined {
  return candidates.find((candidate) => candidate.metricType === metricType);
}

function buildCandidate(
  overrides: Partial<PersonalRecordCandidate> = {},
): PersonalRecordCandidate {
  return {
    exerciseId: BENCH_ID,
    metricType: METRIC_MAX_WEIGHT,
    value: '100.0000',
    unit: 'KG',
    sourceSessionId: SESSION_ID,
    sourceSetId: SET_LOW_ID,
    achievedAt: WORKOUT_DATE,
    ...overrides,
  };
}
