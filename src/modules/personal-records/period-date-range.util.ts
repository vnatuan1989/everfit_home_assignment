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
} from './personal-records.constants';
import {
  throwInvalidDateRange,
  throwInvalidPeriodDate,
} from './personal-records.errors';
import { ParsedPeriodBound } from './personal-records.types';

export function parsePeriodFromDate(
  value: string,
  fieldName: string,
): ParsedPeriodBound {
  const dateOnly = parseDateOnly(value, fieldName);
  if (dateOnly) {
    const start = startOfUtcDay(dateOnly);
    return {
      queryInstant: start,
      inclusiveInstant: start,
      isDateOnly: true,
      responseInstant: start,
    };
  }

  const instant = parseIsoTimestamp(value, fieldName);
  return {
    queryInstant: instant,
    inclusiveInstant: instant,
    isDateOnly: false,
    responseInstant: instant,
  };
}

export function parsePeriodToDate(
  value: string,
  fieldName: string,
): ParsedPeriodBound {
  const dateOnly = parseDateOnly(value, fieldName);
  if (dateOnly) {
    return {
      queryInstant: nextUtcDayStart(dateOnly),
      inclusiveInstant: endOfUtcDay(dateOnly),
      isDateOnly: true,
      responseInstant: endOfUtcDay(dateOnly),
    };
  }

  const instant = parseIsoTimestamp(value, fieldName);
  return {
    queryInstant: instant,
    inclusiveInstant: instant,
    isDateOnly: false,
    responseInstant: instant,
  };
}

export function assertValidPeriodRange(
  fromDate: ParsedPeriodBound,
  toDate: ParsedPeriodBound,
  fromField: string,
  toField: string,
): void {
  if (fromDate.inclusiveInstant.getTime() > toDate.inclusiveInstant.getTime()) {
    throwInvalidDateRange(
      `${fromField} must be less than or equal to ${toField}`,
    );
  }
}

function parseDateOnly(value: string, fieldName: string): Date | null {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < MIN_SUPPORTED_YEAR) {
    throwInvalidPeriodDate(
      `${fieldName} year must be greater than or equal to 100`,
    );
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    throwInvalidPeriodDate(`${fieldName} contains an invalid calendar date`);
  }

  return utcDate;
}

function parseIsoTimestamp(value: string, fieldName: string): Date {
  try {
    return parseIso8601Utc(value);
  } catch (error: unknown) {
    if (error instanceof InvalidUtcDateError) {
      throwInvalidPeriodDate(
        `${fieldName} must be a YYYY-MM-DD date or ISO-8601 timestamp with timezone`,
      );
    }

    throw error;
  }
}
