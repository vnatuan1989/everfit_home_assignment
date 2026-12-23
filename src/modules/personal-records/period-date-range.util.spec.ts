import { BadRequestException } from '@nestjs/common';
import {
  assertValidPeriodRange,
  parsePeriodFromDate,
  parsePeriodToDate,
} from './period-date-range.util';

describe('period-date-range.util', () => {
  it('parses date-only bounds with half-open UTC day intervals', () => {
    const fromDate = parsePeriodFromDate('2026-12-01', 'currentFrom');
    const toDate = parsePeriodToDate('2026-12-31', 'currentTo');

    expect(fromDate.queryInstant.toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    expect(toDate.queryInstant.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(toDate.responseInstant.toISOString()).toBe(
      '2026-12-31T23:59:59.999Z',
    );
    expect(toDate.isDateOnly).toBe(true);
  });

  it('rejects invalid calendar rollovers', () => {
    expect(() => parsePeriodFromDate('2026-02-31', 'currentFrom')).toThrow(
      BadRequestException,
    );
  });

  it('rejects from > to', () => {
    const fromDate = parsePeriodFromDate('2026-12-31', 'currentFrom');
    const toDate = parsePeriodToDate('2026-12-01', 'currentTo');

    expect(() =>
      assertValidPeriodRange(fromDate, toDate, 'currentFrom', 'currentTo'),
    ).toThrow(BadRequestException);
  });
});
