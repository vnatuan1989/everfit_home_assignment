import {
  IDEMPOTENCY_KEY_PATTERN,
  MAX_IDEMPOTENCY_KEY_LENGTH,
} from './workout-logging.constants';
import { throwInvalidIdempotencyKey } from './workout-logging.errors';

export function normalizeIdempotencyKey(
  rawHeader: string | undefined,
): string | undefined {
  if (rawHeader === undefined) {
    return undefined;
  }

  const trimmedKey = rawHeader.trim();
  if (
    trimmedKey.length === 0 ||
    trimmedKey.length > MAX_IDEMPOTENCY_KEY_LENGTH ||
    !IDEMPOTENCY_KEY_PATTERN.test(trimmedKey)
  ) {
    throwInvalidIdempotencyKey(
      'Idempotency-Key must be 1-128 characters of A-Z, a-z, 0-9, ".", "_", ":", or "-"',
    );
  }

  return trimmedKey;
}
