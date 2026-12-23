import { detectWorkoutAnomalies } from './anomaly-detector';
import {
  ANOMALY_TYPE_EXCESSIVE_REPS,
  ANOMALY_TYPE_EXCESSIVE_SETS,
  ANOMALY_TYPE_HIGH_FREQUENCY_LOGGING,
  ANOMALY_TYPE_WEIGHT_SPIKE,
} from './anomaly-detection.constants';

const USER_ID = '550e8400-e29b-41d4-a716-446655440001';
const SESSION_ID = '9f8e7d6c-5b4a-4321-8765-abcdef123456';
const BENCH_ID = 'a1b2c3d4-e5f6-4789-abcd-1234567890ab';

describe('detectWorkoutAnomalies', () => {
  it('returns no flags for a normal workout', () => {
    expect(
      detectWorkoutAnomalies({
        userId: USER_ID,
        sessionId: SESSION_ID,
        exercises: [
          {
            exerciseId: BENCH_ID,
            sets: [{ reps: 5, weightKg: '100.0000' }],
          },
        ],
        baselineMaxWeightKgByExerciseId: new Map([[BENCH_ID, '100.0000']]),
        recentSessionCount: 1,
      }),
    ).toEqual([]);
  });

  it('flags a weight spike at the 1.5x threshold and not just below it', () => {
    const baseline = new Map([[BENCH_ID, '100.0000']]);

    expect(
      detectWorkoutAnomalies({
        userId: USER_ID,
        sessionId: SESSION_ID,
        exercises: [
          {
            exerciseId: BENCH_ID,
            sets: [{ reps: 5, weightKg: '149.9999' }],
          },
        ],
        baselineMaxWeightKgByExerciseId: baseline,
        recentSessionCount: 1,
      }),
    ).toEqual([]);

    const flags = detectWorkoutAnomalies({
      userId: USER_ID,
      sessionId: SESSION_ID,
      exercises: [
        {
          exerciseId: BENCH_ID,
          sets: [{ reps: 5, weightKg: '150.0000' }],
        },
      ],
      baselineMaxWeightKgByExerciseId: baseline,
      recentSessionCount: 1,
    });
    expect(flags).toHaveLength(1);
    expect(flags[0]?.anomalyType).toBe(ANOMALY_TYPE_WEIGHT_SPIKE);
  });

  it('detects a weight spike from lb-converted kilogram baselines', () => {
    const flags = detectWorkoutAnomalies({
      userId: USER_ID,
      sessionId: SESSION_ID,
      exercises: [
        {
          exerciseId: BENCH_ID,
          sets: [{ reps: 5, weightKg: '150.0000' }],
        },
      ],
      baselineMaxWeightKgByExerciseId: new Map([[BENCH_ID, '100.0000']]),
      recentSessionCount: 1,
    });

    expect(flags[0]?.details.baselineWeightKg).toBe('100.0000');
    expect(flags[0]?.details.observedWeightKg).toBe('150.0000');
  });

  it('matches uppercase exercise IDs against lowercase baseline keys', () => {
    const flags = detectWorkoutAnomalies({
      userId: USER_ID.toUpperCase(),
      sessionId: SESSION_ID.toUpperCase(),
      exercises: [
        {
          exerciseId: BENCH_ID.toUpperCase(),
          sets: [{ reps: 5, weightKg: '150.0000' }],
        },
      ],
      baselineMaxWeightKgByExerciseId: new Map([[BENCH_ID, '100.0000']]),
      recentSessionCount: 1,
    });

    expect(flags[0]?.anomalyType).toBe(ANOMALY_TYPE_WEIGHT_SPIKE);
    expect(flags[0]?.details.exerciseId).toBe(BENCH_ID);
  });

  it('flags excessive sets at 20 and not at 19', () => {
    expect(
      detectWorkoutAnomalies({
        userId: USER_ID,
        sessionId: SESSION_ID,
        exercises: [
          {
            exerciseId: BENCH_ID,
            sets: Array.from({ length: 19 }, () => ({
              reps: 5,
              weightKg: '80.0000',
            })),
          },
        ],
        baselineMaxWeightKgByExerciseId: new Map(),
        recentSessionCount: 1,
      }),
    ).toEqual([]);

    const flags = detectWorkoutAnomalies({
      userId: USER_ID,
      sessionId: SESSION_ID,
      exercises: [
        {
          exerciseId: BENCH_ID,
          sets: Array.from({ length: 20 }, () => ({
            reps: 5,
            weightKg: '80.0000',
          })),
        },
      ],
      baselineMaxWeightKgByExerciseId: new Map(),
      recentSessionCount: 1,
    });
    expect(flags[0]?.anomalyType).toBe(ANOMALY_TYPE_EXCESSIVE_SETS);
  });

  it('flags excessive reps at 100 and not at 99', () => {
    expect(
      detectWorkoutAnomalies({
        userId: USER_ID,
        sessionId: SESSION_ID,
        exercises: [
          {
            exerciseId: BENCH_ID,
            sets: [{ reps: 99, weightKg: '60.0000' }],
          },
        ],
        baselineMaxWeightKgByExerciseId: new Map(),
        recentSessionCount: 1,
      }),
    ).toEqual([]);

    const flags = detectWorkoutAnomalies({
      userId: USER_ID,
      sessionId: SESSION_ID,
      exercises: [
        {
          exerciseId: BENCH_ID,
          sets: [{ reps: 100, weightKg: '60.0000' }],
        },
      ],
      baselineMaxWeightKgByExerciseId: new Map(),
      recentSessionCount: 1,
    });
    expect(flags[0]?.anomalyType).toBe(ANOMALY_TYPE_EXCESSIVE_REPS);
  });

  it('flags high-frequency logging at 10 sessions and not at 9', () => {
    expect(
      detectWorkoutAnomalies({
        userId: USER_ID,
        sessionId: SESSION_ID,
        exercises: [
          {
            exerciseId: BENCH_ID,
            sets: [{ reps: 5, weightKg: '80.0000' }],
          },
        ],
        baselineMaxWeightKgByExerciseId: new Map(),
        recentSessionCount: 9,
      }),
    ).toEqual([]);

    const flags = detectWorkoutAnomalies({
      userId: USER_ID,
      sessionId: SESSION_ID,
      exercises: [
        {
          exerciseId: BENCH_ID,
          sets: [{ reps: 5, weightKg: '80.0000' }],
        },
      ],
      baselineMaxWeightKgByExerciseId: new Map(),
      recentSessionCount: 10,
    });
    expect(flags[0]?.anomalyType).toBe(ANOMALY_TYPE_HIGH_FREQUENCY_LOGGING);
  });
});
