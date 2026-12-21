import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EnvironmentVariables,
  LogLevel,
  NodeEnv,
  parseCorsOrigins,
} from './env.validation';

@Injectable()
export class AppConfigService {
  constructor(
    private readonly configService: ConfigService<EnvironmentVariables, true>,
  ) {}

  get nodeEnv(): NodeEnv {
    return this.configService.get('nodeEnv', { infer: true });
  }

  get port(): number {
    return this.configService.get('port', { infer: true });
  }

  get databaseUrl(): string {
    return this.configService.get('databaseUrl', { infer: true });
  }

  get logLevel(): LogLevel {
    return this.configService.get('logLevel', { infer: true });
  }

  get corsOrigins(): string[] {
    return parseCorsOrigins(
      this.configService.get('corsOrigins', { infer: true }),
    );
  }

  get bodyLimit(): string {
    return this.configService.get('bodyLimit', { infer: true });
  }

  get maxExercisesPerSession(): number {
    return this.configService.get('maxExercisesPerSession', { infer: true });
  }

  get maxSetsPerExercise(): number {
    return this.configService.get('maxSetsPerExercise', { infer: true });
  }

  get defaultPageLimit(): number {
    return this.configService.get('defaultPageLimit', { infer: true });
  }

  get maxPageLimit(): number {
    return this.configService.get('maxPageLimit', { infer: true });
  }

  get rateLimitTtlMs(): number {
    return this.configService.get('rateLimitTtlMs', { infer: true });
  }

  get rateLimitMax(): number {
    return this.configService.get('rateLimitMax', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === NodeEnv.PRODUCTION;
  }
}
