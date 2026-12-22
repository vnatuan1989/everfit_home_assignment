import { BadRequestException } from '@nestjs/common';
import { normalizeIdempotencyKey } from './idempotency-key.util';

describe('normalizeIdempotencyKey', () => {
  it('returns undefined when the header is omitted', () => {
    expect(normalizeIdempotencyKey(undefined)).toBeUndefined();
  });

  it('trims a valid key', () => {
    expect(normalizeIdempotencyKey('  wk-20261221-user123-001  ')).toBe(
      'wk-20261221-user123-001',
    );
  });

  it('rejects empty, overlong, and unsafe keys', () => {
    expect(() => normalizeIdempotencyKey('   ')).toThrow(BadRequestException);
    expect(() => normalizeIdempotencyKey('a'.repeat(129))).toThrow(
      BadRequestException,
    );
    expect(() => normalizeIdempotencyKey('bad key')).toThrow(
      BadRequestException,
    );
    expect(() => normalizeIdempotencyKey('bad/key')).toThrow(
      BadRequestException,
    );
  });
});
