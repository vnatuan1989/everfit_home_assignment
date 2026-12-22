import { createHash, timingSafeEqual } from 'crypto';
import Decimal from 'decimal.js';
import { parseIso8601Utc } from '../../common/utils/utc-date.util';
import { CreateWorkoutDto } from './create-workout.dto';
import { DEFAULT_SOURCE_TYPE } from './workout-logging.constants';

export function hashCanonicalWorkoutRequest(input: CreateWorkoutDto): string {
  const canonicalPayload = canonicalizeValue(
    buildCanonicalWorkoutPayload(input),
  );
  return createHash('sha256')
    .update(JSON.stringify(canonicalPayload))
    .digest('hex');
}

export function hashesEqual(leftHash: string, rightHash: string): boolean {
  const leftBuffer = Buffer.from(leftHash, 'hex');
  const rightBuffer = Buffer.from(rightHash, 'hex');

  if (
    leftBuffer.length === 0 ||
    leftBuffer.length !== rightBuffer.length ||
    leftHash.length !== rightHash.length
  ) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}

function buildCanonicalWorkoutPayload(
  input: CreateWorkoutDto,
): Record<string, unknown> {
  return {
    userId: input.userId.toLowerCase(),
    workoutDate: parseIso8601Utc(input.workoutDate).toISOString(),
    sourceType: input.sourceType ?? DEFAULT_SOURCE_TYPE,
    exercises: input.exercises.map((exercise, exerciseIndex) => ({
      exerciseId: exercise.exerciseId?.toLowerCase() ?? null,
      exerciseCode: exercise.exerciseCode?.trim().toUpperCase() ?? null,
      exerciseName: exercise.exerciseName?.trim().toLowerCase() ?? null,
      position: exercise.position ?? exerciseIndex + 1,
      sets: exercise.sets.map((set, setIndex) => ({
        setNumber: set.setNumber ?? setIndex + 1,
        reps: set.reps,
        weight: new Decimal(set.weight.toString()).toFixed(4),
        unit: set.unit.trim().toLowerCase(),
      })),
    })),
  };
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }

  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const canonicalRecord: Record<string, unknown> = {};

    for (const key of sortedKeys) {
      canonicalRecord[key] = canonicalizeValue(record[key]);
    }

    return canonicalRecord;
  }

  return value;
}
