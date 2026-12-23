import { Module } from '@nestjs/common';
import { LoggerModule } from './common/logger/logger.module';
import { AppConfigModule } from './config/app-config.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { ExerciseCatalogModule } from './modules/exercise-catalog/exercise-catalog.module';
import { PersonalRecordsModule } from './modules/personal-records/personal-records.module';
import { UnitConversionModule } from './modules/unit-conversion/unit-conversion.module';
import { WorkoutHistoryModule } from './modules/workout-history/workout-history.module';
import { WorkoutLoggingModule } from './modules/workout-logging/workout-logging.module';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule,
    PrismaModule,
    HealthModule,
    UnitConversionModule,
    ExerciseCatalogModule,
    WorkoutLoggingModule,
    WorkoutHistoryModule,
    PersonalRecordsModule,
  ],
})
export class AppModule {}
