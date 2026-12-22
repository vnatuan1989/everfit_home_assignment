import { Injectable } from '@nestjs/common';
import { PrismaService } from '../infrastructure/prisma/prisma.service';

export type HealthStatus = {
  status: 'ok' | 'error';
  database: 'up' | 'down';
  timestamp: string;
};

@Injectable()
export class HealthService {
  constructor(private readonly prismaService: PrismaService) {}

  async checkHealth(): Promise<HealthStatus> {
    const isDatabaseUp = await this.prismaService.checkHealth();

    return {
      status: isDatabaseUp ? 'ok' : 'error',
      database: isDatabaseUp ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };
  }
}
