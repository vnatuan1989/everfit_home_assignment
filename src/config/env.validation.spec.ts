import 'reflect-metadata';
import { NodeEnv, validateEnv } from './env.validation';

function buildValidEnv(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    NODE_ENV: 'development',
    PORT: '3000',
    DATABASE_URL:
      'postgresql://everfit:change_me_local_only@127.0.0.1:5432/everfit_workout?schema=public',
    LOG_LEVEL: 'info',
    CORS_ORIGINS: 'http://localhost:3000',
    BODY_LIMIT: '1mb',
    MAX_EXERCISES_PER_SESSION: '50',
    MAX_SETS_PER_EXERCISE: '50',
    DEFAULT_PAGE_LIMIT: '20',
    MAX_PAGE_LIMIT: '100',
    RATE_LIMIT_TTL_MS: '60000',
    RATE_LIMIT_MAX: '100',
    ...overrides,
  };
}

describe('validateEnv', () => {
  it('returns typed configuration when all required variables are valid', () => {
    const inputEnv = buildValidEnv();

    const actualConfig = validateEnv(inputEnv);

    expect(actualConfig.nodeEnv).toBe(NodeEnv.DEVELOPMENT);
    expect(actualConfig.port).toBe(3000);
    expect(actualConfig.databaseUrl).toBe(inputEnv.DATABASE_URL);
    expect(actualConfig.logLevel).toBe('info');
    expect(actualConfig.corsOrigins).toBe('http://localhost:3000');
    expect(actualConfig.bodyLimit).toBe('1mb');
    expect(actualConfig.maxExercisesPerSession).toBe(50);
    expect(actualConfig.maxSetsPerExercise).toBe(50);
    expect(actualConfig.defaultPageLimit).toBe(20);
    expect(actualConfig.maxPageLimit).toBe(100);
    expect(actualConfig.rateLimitTtlMs).toBe(60000);
    expect(actualConfig.rateLimitMax).toBe(100);
  });

  it('fails fast when DATABASE_URL is missing', () => {
    const inputEnv = buildValidEnv();
    delete inputEnv.DATABASE_URL;

    expect(() => validateEnv(inputEnv)).toThrow(
      /Environment validation failed:.*DATABASE_URL/,
    );
  });

  it('fails fast when PORT is invalid', () => {
    const inputEnv = buildValidEnv({ PORT: '70000' });

    expect(() => validateEnv(inputEnv)).toThrow(
      /Environment validation failed:.*PORT must be between 1 and 65535/,
    );
  });

  it('fails fast when NODE_ENV is invalid', () => {
    const inputEnv = buildValidEnv({ NODE_ENV: 'staging' });

    expect(() => validateEnv(inputEnv)).toThrow(
      /Environment validation failed:.*NODE_ENV must be one of: development, production, test/,
    );
  });
});
