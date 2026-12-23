import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const BENCHMARK_UUID_PREFIX = 'bbbbbbbb';
export const BENCHMARK_USER_COUNT = 30;
export const BENCHMARK_HEAVY_USER_INDEXES = [1, 2] as const;
export const BENCHMARK_HEAVY_USER_SESSION_COUNTS = [1100, 1000] as const;
export const BENCHMARK_REGULAR_USER_SESSION_COUNT = 104;
export const BENCHMARK_EXERCISES_PER_SESSION = 3;
export const BENCHMARK_SETS_PER_EXERCISE = 4;
export const BENCHMARK_SOFT_DELETE_MODULUS = 20;
export const BENCHMARK_INSERT_CHUNK_SIZE = 5000;
export const BENCHMARK_HISTORY_PAGE_SIZE = 20;
export const BENCHMARK_PR_HISTORY_LIMIT = 100;
export const BENCHMARK_HIGH_FREQUENCY_WINDOW_MS = 60 * 60 * 1000;
export const BENCHMARK_LIKE_PATTERN = '%bench%';
export const BENCHMARK_MUSCLE_GROUP_CODE = 'CHEST';
export const BENCHMARK_FROM_DATE = new Date('2026-01-01T00:00:00.000Z');
export const BENCHMARK_TO_DATE_EXCLUSIVE = new Date('2026-07-01T00:00:00.000Z');
export const BENCHMARK_COMPARE_FROM_DATE = new Date('2026-05-01T00:00:00.000Z');
export const BENCHMARK_COMPARE_TO_DATE_EXCLUSIVE = new Date(
  '2026-05-31T00:00:00.000Z',
);
export const BENCHMARK_EPOCH = new Date('2026-01-01T08:00:00.000Z');
export const BENCHMARK_LB_TO_KG_FACTOR = '0.45359237';

export const BENCHMARK_USER_IDS = Array.from(
  { length: BENCHMARK_USER_COUNT },
  (_value, index) => buildBenchmarkUuid(0, index + 1),
);

export const BENCHMARK_HEAVY_USER_ID = BENCHMARK_USER_IDS[0] ?? '';

export function buildBenchmarkUuid(kind: number, index: number): string {
  const kindHex = kind.toString(16).padStart(4, '0');
  const indexHex = index.toString(16).padStart(12, '0');
  return `${BENCHMARK_UUID_PREFIX}-${kindHex}-4000-8000-${indexHex}`;
}

export function truncateToUtcMilliseconds(value: Date): Date {
  const truncated = new Date(value.getTime());
  truncated.setUTCMilliseconds(truncated.getUTCMilliseconds());
  return truncated;
}

export function requireDatabaseUrl(failureMessage: string): string {
  if (!process.env.DATABASE_URL) {
    loadDotEnvFile();
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(failureMessage);
  }

  return databaseUrl;
}

function loadDotEnvFile(): void {
  try {
    const contents = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
    for (const line of contents.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0 || trimmed.startsWith('#')) {
        continue;
      }

      const separatorIndex = trimmed.indexOf('=');
      if (separatorIndex <= 0) {
        continue;
      }

      const key = trimmed.slice(0, separatorIndex);
      const value = trimmed.slice(separatorIndex + 1);
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // DATABASE_URL may already be provided by the process environment.
  }
}
