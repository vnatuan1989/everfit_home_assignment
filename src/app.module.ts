import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from './common/logger/logger.module';
import { AppConfigModule } from './config/app-config.module';
import { AppConfigService } from './config/app-config.service';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { AnomalyDetectionModule } from './modules/anomaly-detection/anomaly-detection.module';
import { ExerciseCatalogModule } from './modules/exercise-catalog/exercise-catalog.module';
import { PersonalRecordsModule } from './modules/personal-records/personal-records.module';
import { UnitConversionModule } from './modules/unit-conversion/unit-conversion.module';
import { WorkoutHistoryModule } from './modules/workout-history/workout-history.module';
import { WorkoutLoggingModule } from './modules/workout-logging/workout-logging.module';

@Module({
  imports: [
    AppConfigModule,
    ThrottlerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (appConfigService: AppConfigService) => ({
        throttlers: [
          {
            ttl: appConfigService.rateLimitTtlMs,
            limit: appConfigService.rateLimitMax,
          },
        ],
      }),
    }),
    LoggerModule,
    PrismaModule,
    HealthModule,
    UnitConversionModule,
    ExerciseCatalogModule,
    WorkoutLoggingModule,
    WorkoutHistoryModule,
    PersonalRecordsModule,
    AnomalyDetectionModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
