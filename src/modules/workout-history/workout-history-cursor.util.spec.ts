import { BadRequestException } from '@nestjs/common';
import {
  decodeWorkoutHistoryCursor,
  encodeWorkoutHistoryCursor,
} from './workout-history-cursor.util';
import { MAX_CURSOR_LENGTH } from './workout-history.constants';

const SESSION_ID = '9f8e7d6c-5b4a-4321-8765-abcdef123456';
const WORKOUT_DATE = new Date('2026-12-21T01:00:00.000Z');

describe('workout-history-cursor.util', () => {
  it('round-trips workoutDate and id through a base64url cursor', () => {
    const cursor = encodeWorkoutHistoryCursor(WORKOUT_DATE, SESSION_ID);
    const decoded = decodeWorkoutHistoryCursor(cursor);

    expect(decoded.id).toBe(SESSION_ID);
    expect(decoded.workoutDate.toISOString()).toBe('2026-12-21T01:00:00.000Z');
  });

  it('rejects malformed, tampered, and oversized cursors', () => {
    expect(() => decodeWorkoutHistoryCursor('%%%')).toThrow(
      BadRequestException,
    );
    expect(() => decodeWorkoutHistoryCursor('not-json')).toThrow(
      BadRequestException,
    );

    const extraKeyCursor = Buffer.from(
      JSON.stringify({
        workoutDate: '2026-12-21T01:00:00.000Z',
        id: SESSION_ID,
        extra: true,
      }),
      'utf8',
    ).toString('base64url');
    expect(() => decodeWorkoutHistoryCursor(extraKeyCursor)).toThrow(
      BadRequestException,
    );

    const invalidIdCursor = Buffer.from(
      JSON.stringify({
        workoutDate: '2026-12-21T01:00:00.000Z',
        id: 'not-a-uuid',
      }),
      'utf8',
    ).toString('base64url');
    expect(() => decodeWorkoutHistoryCursor(invalidIdCursor)).toThrow(
      BadRequestException,
    );

    const oversizedCursor = 'a'.repeat(MAX_CURSOR_LENGTH + 1);
    expect(() => decodeWorkoutHistoryCursor(oversizedCursor)).toThrow(
      BadRequestException,
    );
  });
});
