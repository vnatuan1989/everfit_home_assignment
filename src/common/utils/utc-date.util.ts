const ISO_8601_WITH_TIMEZONE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const MILLISECONDS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const MAX_TIMEZONE_OFFSET_HOURS = 14;

export class InvalidUtcDateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidUtcDateError';
  }
}

export function parseIso8601Utc(value: string): Date {
  if (
    typeof value !== 'string' ||
    value.trim() !== value ||
    value.length === 0
  ) {
    throw new InvalidUtcDateError(
      'Timestamp must be an ISO-8601 string with an explicit timezone',
    );
  }

  const match = ISO_8601_WITH_TIMEZONE_PATTERN.exec(value);
  if (!match) {
    throw new InvalidUtcDateError(
      'Timestamp must be an ISO-8601 string with an explicit timezone',
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const millisecond = parseMillisecond(match[7]);
  const timezone = match[8];

  if (!timezone) {
    throw new InvalidUtcDateError(
      'Timestamp must be an ISO-8601 string with an explicit timezone',
    );
  }

  assertValidCalendarDate(year, month, day);
  assertValidClockTime(hour, minute, second);

  const offsetMinutes = parseTimezoneOffsetMinutes(timezone);
  const utcMillis =
    Date.UTC(year, month - 1, day, hour, minute, second, millisecond) -
    offsetMinutes * MILLISECONDS_PER_MINUTE;

  return new Date(utcMillis);
}

export function startOfUtcDay(value: Date): Date {
  assertValidDate(value);
  return new Date(
    Date.UTC(
      value.getUTCFullYear(),
      value.getUTCMonth(),
      value.getUTCDate(),
      0,
      0,
      0,
      0,
    ),
  );
}

export function endOfUtcDay(value: Date): Date {
  assertValidDate(value);
  return new Date(
    Date.UTC(
      value.getUTCFullYear(),
      value.getUTCMonth(),
      value.getUTCDate(),
      23,
      59,
      59,
      999,
    ),
  );
}

export function nextUtcDayStart(value: Date): Date {
  assertValidDate(value);
  return new Date(
    Date.UTC(
      value.getUTCFullYear(),
      value.getUTCMonth(),
      value.getUTCDate() + 1,
      0,
      0,
      0,
      0,
    ),
  );
}

function parseMillisecond(fraction: string | undefined): number {
  if (!fraction) {
    return 0;
  }

  return Number(fraction.padEnd(3, '0'));
}

function parseTimezoneOffsetMinutes(timezone: string): number {
  if (timezone === 'Z') {
    return 0;
  }

  const sign = timezone.startsWith('-') ? -1 : 1;
  const hours = Number(timezone.slice(1, 3));
  const minutes = Number(timezone.slice(4, 6));

  if (
    hours > MAX_TIMEZONE_OFFSET_HOURS ||
    minutes > 59 ||
    (hours === MAX_TIMEZONE_OFFSET_HOURS && minutes !== 0)
  ) {
    throw new InvalidUtcDateError('Timestamp timezone offset is invalid');
  }

  return sign * (hours * MINUTES_PER_HOUR + minutes);
}

function assertValidCalendarDate(
  year: number,
  month: number,
  day: number,
): void {
  if (month < 1 || month > 12) {
    throw new InvalidUtcDateError(
      'Timestamp contains an invalid calendar date',
    );
  }

  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new InvalidUtcDateError(
      'Timestamp contains an invalid calendar date',
    );
  }
}

function assertValidClockTime(
  hour: number,
  minute: number,
  second: number,
): void {
  if (hour > 23 || minute > 59 || second > 59) {
    throw new InvalidUtcDateError('Timestamp contains an invalid clock time');
  }
}

function getDaysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) {
    return 29;
  }

  const daysInMonth = DAYS_IN_MONTH[month - 1];
  if (daysInMonth === undefined) {
    throw new InvalidUtcDateError(
      'Timestamp contains an invalid calendar date',
    );
  }

  return daysInMonth;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function assertValidDate(value: Date): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new InvalidUtcDateError('Value must be a valid Date');
  }
}
