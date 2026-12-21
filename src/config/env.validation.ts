import { plainToInstance, Type, Expose } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsString,
  Matches,
  Max,
  Min,
  Validate,
  ValidationArguments,
  ValidationError,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  DEVELOPMENT = 'development',
  PRODUCTION = 'production',
  TEST = 'test',
}

export enum LogLevel {
  FATAL = 'fatal',
  ERROR = 'error',
  WARN = 'warn',
  INFO = 'info',
  DEBUG = 'debug',
  TRACE = 'trace',
  SILENT = 'silent',
}

const BODY_LIMIT_PATTERN = /^[1-9]\d*(b|kb|mb)$/i;
const MAX_PAGE_LIMIT_CAP = 100;

@ValidatorConstraint({ name: 'isPostgresUrl', async: false })
export class IsPostgresUrlConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string' || value.trim() === '') {
      return false;
    }

    try {
      const parsedUrl = new URL(value);
      return (
        parsedUrl.protocol === 'postgresql:' ||
        parsedUrl.protocol === 'postgres:'
      );
    } catch {
      return false;
    }
  }

  defaultMessage(): string {
    return 'DATABASE_URL must be a valid postgresql:// or postgres:// URL';
  }
}

@ValidatorConstraint({ name: 'isCorsOriginList', async: false })
export class IsCorsOriginListConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string' || value.trim() === '') {
      return false;
    }

    const origins = value.split(',').map((origin) => origin.trim());
    if (origins.length === 0 || origins.some((origin) => origin === '')) {
      return false;
    }

    return origins.every((origin) => {
      if (origin === '*') {
        return false;
      }

      try {
        const parsedOrigin = new URL(origin);
        return (
          parsedOrigin.protocol === 'http:' ||
          parsedOrigin.protocol === 'https:'
        );
      } catch {
        return false;
      }
    });
  }

  defaultMessage(): string {
    return 'CORS_ORIGINS must be a comma-separated list of http(s) origins and must not include *';
  }
}

@ValidatorConstraint({ name: 'pageLimitOrder', async: false })
export class PageLimitOrderConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const environment = args.object as EnvironmentVariables;
    if (
      typeof environment.defaultPageLimit !== 'number' ||
      typeof environment.maxPageLimit !== 'number'
    ) {
      return true;
    }

    return environment.defaultPageLimit <= environment.maxPageLimit;
  }

  defaultMessage(): string {
    return 'DEFAULT_PAGE_LIMIT must be less than or equal to MAX_PAGE_LIMIT';
  }
}

export class EnvironmentVariables {
  @Expose({ name: 'NODE_ENV' })
  @IsEnum(NodeEnv, {
    message: 'NODE_ENV must be one of: development, production, test',
  })
  nodeEnv!: NodeEnv;

  @Expose({ name: 'PORT' })
  @Type(() => Number)
  @IsInt({ message: 'PORT must be an integer' })
  @Min(1, { message: 'PORT must be between 1 and 65535' })
  @Max(65535, { message: 'PORT must be between 1 and 65535' })
  port!: number;

  @Expose({ name: 'DATABASE_URL' })
  @IsString({ message: 'DATABASE_URL is required' })
  @Validate(IsPostgresUrlConstraint)
  databaseUrl!: string;

  @Expose({ name: 'LOG_LEVEL' })
  @IsEnum(LogLevel, {
    message:
      'LOG_LEVEL must be one of: fatal, error, warn, info, debug, trace, silent',
  })
  logLevel!: LogLevel;

  @Expose({ name: 'CORS_ORIGINS' })
  @IsString({ message: 'CORS_ORIGINS is required' })
  @Validate(IsCorsOriginListConstraint)
  corsOrigins!: string;

  @Expose({ name: 'BODY_LIMIT' })
  @IsString({ message: 'BODY_LIMIT is required' })
  @Matches(BODY_LIMIT_PATTERN, {
    message: 'BODY_LIMIT must be a size string such as 1mb',
  })
  bodyLimit!: string;

  @Expose({ name: 'MAX_EXERCISES_PER_SESSION' })
  @Type(() => Number)
  @IsInt({ message: 'MAX_EXERCISES_PER_SESSION must be an integer' })
  @Min(1, { message: 'MAX_EXERCISES_PER_SESSION must be at least 1' })
  maxExercisesPerSession!: number;

  @Expose({ name: 'MAX_SETS_PER_EXERCISE' })
  @Type(() => Number)
  @IsInt({ message: 'MAX_SETS_PER_EXERCISE must be an integer' })
  @Min(1, { message: 'MAX_SETS_PER_EXERCISE must be at least 1' })
  maxSetsPerExercise!: number;

  @Expose({ name: 'DEFAULT_PAGE_LIMIT' })
  @Type(() => Number)
  @IsInt({ message: 'DEFAULT_PAGE_LIMIT must be an integer' })
  @Min(1, { message: 'DEFAULT_PAGE_LIMIT must be at least 1' })
  @Validate(PageLimitOrderConstraint)
  defaultPageLimit!: number;

  @Expose({ name: 'MAX_PAGE_LIMIT' })
  @Type(() => Number)
  @IsInt({ message: 'MAX_PAGE_LIMIT must be an integer' })
  @Min(1, { message: 'MAX_PAGE_LIMIT must be at least 1' })
  @Max(MAX_PAGE_LIMIT_CAP, {
    message: `MAX_PAGE_LIMIT must be at most ${MAX_PAGE_LIMIT_CAP}`,
  })
  maxPageLimit!: number;

  @Expose({ name: 'RATE_LIMIT_TTL_MS' })
  @Type(() => Number)
  @IsInt({ message: 'RATE_LIMIT_TTL_MS must be an integer' })
  @Min(1, { message: 'RATE_LIMIT_TTL_MS must be at least 1' })
  rateLimitTtlMs!: number;

  @Expose({ name: 'RATE_LIMIT_MAX' })
  @Type(() => Number)
  @IsInt({ message: 'RATE_LIMIT_MAX must be an integer' })
  @Min(1, { message: 'RATE_LIMIT_MAX must be at least 1' })
  rateLimitMax!: number;
}

function formatValidationErrors(errors: ValidationError[]): string {
  return errors
    .map((error) => {
      const constraintMessages = error.constraints
        ? Object.values(error.constraints)
        : [];
      const nestedMessages = error.children
        ? formatValidationErrors(error.children)
        : '';
      return [...constraintMessages, nestedMessages]
        .filter((message) => message.length > 0)
        .join('; ');
    })
    .filter((message) => message.length > 0)
    .join('; ');
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: false,
    excludeExtraneousValues: true,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
  });

  if (errors.length > 0) {
    throw new Error(
      `Environment validation failed: ${formatValidationErrors(errors)}`,
    );
  }

  return validatedConfig;
}

export function parseCorsOrigins(corsOrigins: string): string[] {
  return corsOrigins.split(',').map((origin) => origin.trim());
}
