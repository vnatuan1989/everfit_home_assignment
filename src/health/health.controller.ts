import { Controller, Get, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Response } from 'express';
import { HealthService, HealthStatus } from './health.service';

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @SkipThrottle()
  @Get(['health', 'api/v1/health'])
  @ApiOperation({ summary: 'Check application and database health' })
  @ApiOkResponse({
    description: 'Application is healthy and PostgreSQL is reachable',
    schema: {
      example: {
        status: 'ok',
        database: 'up',
        timestamp: '2026-12-21T08:00:00.000Z',
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'PostgreSQL ping failed',
    schema: {
      example: {
        status: 'error',
        database: 'down',
        timestamp: '2026-12-21T08:00:00.000Z',
      },
    },
  })
  async getHealth(
    @Res({ passthrough: true }) response: Response,
  ): Promise<HealthStatus> {
    const health = await this.healthService.checkHealth();
    response.status(health.database === 'up' ? 200 : 503);
    return health;
  }
}
