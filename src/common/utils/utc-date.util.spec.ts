import {
  endOfUtcDay,
  InvalidUtcDateError,
  nextUtcDayStart,
  parseIso8601Utc,
  startOfUtcDay,
} from './utc-date.util';

describe('utc-date.util', () => {
  it('parses ISO-8601 UTC timestamps and offset timestamps into UTC Dates', () => {
    const utcTimestamp = parseIso8601Utc('2026-12-21T08:00:00.000Z');
    const offsetTimestamp = parseIso8601Utc('2026-12-21T15:00:00+07:00');

    expect(utcTimestamp.toISOString()).toBe('2026-12-21T08:00:00.000Z');
    expect(offsetTimestamp.toISOString()).toBe('2026-12-21T08:00:00.000Z');
  });

  it('rejects calendar rollover, non-ISO formats, and missing timezones', () => {
    expect(() => parseIso8601Utc('2026-02-31T00:00:00.000Z')).toThrow(
      InvalidUtcDateError,
    );
    expect(() => parseIso8601Utc('2026-12-21 08:00:00Z')).toThrow(
      InvalidUtcDateError,
    );
    expect(() => parseIso8601Utc('2026-12-21T08:00:00')).toThrow(
      InvalidUtcDateError,
    );
    expect(() => parseIso8601Utc('2026-12-21')).toThrow(InvalidUtcDateError);
    expect(() => parseIso8601Utc('December 21, 2026')).toThrow(
      InvalidUtcDateError,
    );
  });

  it('accepts leap-day timestamps and rejects non-leap February 29', () => {
    const leapDay = parseIso8601Utc('2024-02-29T00:00:00Z');

    expect(leapDay.toISOString()).toBe('2024-02-29T00:00:00.000Z');
    expect(() => parseIso8601Utc('2026-02-29T00:00:00Z')).toThrow(
      InvalidUtcDateError,
    );
  });

  it('returns deterministic UTC day boundaries for a fixed timestamp', () => {
    const inputTimestamp = parseIso8601Utc('2026-12-21T15:00:00+07:00');

    expect(startOfUtcDay(inputTimestamp).toISOString()).toBe(
      '2026-12-21T00:00:00.000Z',
    );
    expect(endOfUtcDay(inputTimestamp).toISOString()).toBe(
      '2026-12-21T23:59:59.999Z',
    );
    expect(nextUtcDayStart(inputTimestamp).toISOString()).toBe(
      '2026-12-22T00:00:00.000Z',
    );
  });
});
