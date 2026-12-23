import { parseIso8601Utc } from '../../common/utils/utc-date.util';
import { MAX_CURSOR_LENGTH, UUID_PATTERN } from './workout-history.constants';
import { throwInvalidCursor } from './workout-history.errors';
import {
  DecodedWorkoutHistoryCursor,
  WorkoutHistoryCursorPayload,
} from './workout-history.types';

const CURSOR_KEYS = ['id', 'workoutDate'] as const;

/**
 * Cursor timestamps use millisecond ISO-8601 strings from JavaScript Date.
 * Prisma returns timestamptz values as millisecond-precision Dates, so
 * encode/decode stays consistent at millisecond resolution. Sessions that
 * share the same millisecond are ordered by id DESC.
 */
export function encodeWorkoutHistoryCursor(
  workoutDate: Date,
  id: string,
): string {
  const payload: WorkoutHistoryCursorPayload = {
    workoutDate: workoutDate.toISOString(),
    id,
  };

  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeWorkoutHistoryCursor(
  cursor: string,
): DecodedWorkoutHistoryCursor {
  if (typeof cursor !== 'string' || cursor.length === 0) {
    throwInvalidCursor('Cursor is malformed');
  }

  if (cursor.length > MAX_CURSOR_LENGTH) {
    throwInvalidCursor('Cursor exceeds the maximum allowed length');
  }

  let decodedJson: string;
  try {
    const decodedBuffer = Buffer.from(cursor, 'base64url');
    if (decodedBuffer.toString('base64url') !== cursor) {
      throw new Error('Cursor is not valid base64url');
    }
    decodedJson = decodedBuffer.toString('utf8');
  } catch {
    throwInvalidCursor('Cursor is not valid base64url');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodedJson) as unknown;
  } catch {
    throwInvalidCursor('Cursor payload is not valid JSON');
  }

  if (!isCursorPayload(parsed)) {
    throwInvalidCursor('Cursor payload schema is invalid');
  }

  if (!UUID_PATTERN.test(parsed.id)) {
    throwInvalidCursor('Cursor id must be a valid UUID');
  }

  let workoutDate: Date;
  try {
    workoutDate = parseIso8601Utc(parsed.workoutDate);
  } catch {
    throwInvalidCursor('Cursor workoutDate must be a valid ISO-8601 timestamp');
  }

  return {
    workoutDate,
    id: parsed.id.toLowerCase(),
  };
}

function isCursorPayload(value: unknown): value is WorkoutHistoryCursorPayload {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (keys.length !== CURSOR_KEYS.length) {
    return false;
  }

  if (keys[0] !== CURSOR_KEYS[0] || keys[1] !== CURSOR_KEYS[1]) {
    return false;
  }

  return (
    typeof record.workoutDate === 'string' && typeof record.id === 'string'
  );
}
