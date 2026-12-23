import {
  InvalidUtcDateError,
  endOfUtcDay,
  nextUtcDayStart,
  parseIso8601Utc,
  startOfUtcDay,
} from '../../common/utils/utc-date.util';
import {
  DATE_ONLY_PATTERN,
  MIN_SUPPORTED_YEAR,
} from './workout-history.constants';
import {
  throwInvalidDateRange,
  throwInvalidHistoryDate,
} from './workout-history.errors';
import { ParsedHistoryDateBound } from './workout-history.types';

export function parseHistoryFromDate(value: string): ParsedHistoryDateBound {
  const dateOnly = parseDateOnly(value);
  if (dateOnly) {
    const start = startOfUtcDay(dateOnly);
    return {
      queryInstant: start,
      inclusiveInstant: start,
      isDateOnly: true,
    };
  }

  const instant = parseIsoTimestamp(value, 'fromDate');
  return {
    queryInstant: instant,
    inclusiveInstant: instant,
    isDateOnly: false,
  };
}

export function parseHistoryToDate(value: string): ParsedHistoryDateBound {
  const dateOnly = parseDateOnly(value);
  if (dateOnly) {
    return {
      queryInstant: nextUtcDayStart(dateOnly),
      inclusiveInstant: endOfUtcDay(dateOnly),
      isDateOnly: true,
    };
  }

  const instant = parseIsoTimestamp(value, 'toDate');
  return {
    queryInstant: instant,
    inclusiveInstant: instant,
    isDateOnly: false,
  };
}

export function assertValidHistoryDateRange(
  fromDate: ParsedHistoryDateBound | undefined,
  toDate: ParsedHistoryDateBound | undefined,
): void {
  if (!fromDate || !toDate) {
    return;
  }

  if (fromDate.inclusiveInstant.getTime() > toDate.inclusiveInstant.getTime()) {
    throwInvalidDateRange();
  }
}

function parseDateOnly(value: string): Date | null {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < MIN_SUPPORTED_YEAR) {
    throwInvalidHistoryDate('Date year must be greater than or equal to 100');
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    throwInvalidHistoryDate('Date contains an invalid calendar date');
  }

  return utcDate;
}

function parseIsoTimestamp(value: string, fieldName: string): Date {
  try {
    return parseIso8601Utc(value);
  } catch (error: unknown) {
    if (error instanceof InvalidUtcDateError) {
      throwInvalidHistoryDate(
        `${fieldName} must be a YYYY-MM-DD date or ISO-8601 timestamp with timezone`,
      );
    }

    throw error;
  }
}
