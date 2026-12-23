import { BadRequestException } from '@nestjs/common';
import {
  assertValidHistoryDateRange,
  parseHistoryFromDate,
  parseHistoryToDate,
} from './history-date-range.util';

describe('history-date-range.util', () => {
  it('expands date-only bounds to a half-open UTC day range', () => {
    const fromDate = parseHistoryFromDate('2026-12-21');
    const toDate = parseHistoryToDate('2026-12-21');

    expect(fromDate.isDateOnly).toBe(true);
    expect(fromDate.queryInstant.toISOString()).toBe(
      '2026-12-21T00:00:00.000Z',
    );
    expect(toDate.isDateOnly).toBe(true);
    expect(toDate.queryInstant.toISOString()).toBe('2026-12-22T00:00:00.000Z');
    expect(toDate.inclusiveInstant.toISOString()).toBe(
      '2026-12-21T23:59:59.999Z',
    );
  });

  it('keeps ISO-8601 timestamps as exact inclusive bounds', () => {
    const fromDate = parseHistoryFromDate('2026-12-21T08:00:00+07:00');
    const toDate = parseHistoryToDate('2026-12-21T23:59:59.999Z');

    expect(fromDate.isDateOnly).toBe(false);
    expect(fromDate.queryInstant.toISOString()).toBe(
      '2026-12-21T01:00:00.000Z',
    );
    expect(toDate.queryInstant.toISOString()).toBe('2026-12-21T23:59:59.999Z');
  });

  it('rejects fromDate after toDate and invalid calendar dates', () => {
    const fromDate = parseHistoryFromDate('2026-12-22');
    const toDate = parseHistoryToDate('2026-12-21');

    expect(() => assertValidHistoryDateRange(fromDate, toDate)).toThrow(
      BadRequestException,
    );
    expect(() => parseHistoryFromDate('2026-02-31')).toThrow(
      BadRequestException,
    );
    expect(() => parseHistoryToDate('2026-12-21T01:00:00')).toThrow(
      BadRequestException,
    );
  });
});
