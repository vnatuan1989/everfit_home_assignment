import { Module } from '@nestjs/common';
import { AnomalyDetectionModule } from '../anomaly-detection/anomaly-detection.module';
import { ExerciseCatalogModule } from '../exercise-catalog/exercise-catalog.module';
import { PersonalRecordsModule } from '../personal-records/personal-records.module';
import { UnitConversionModule } from '../unit-conversion/unit-conversion.module';
import { WorkoutLoggingController } from './workout-logging.controller';
import { WorkoutLoggingService } from './workout-logging.service';

@Module({
  imports: [
    ExerciseCatalogModule,
    UnitConversionModule,
    PersonalRecordsModule,
    AnomalyDetectionModule,
  ],
  controllers: [WorkoutLoggingController],
  providers: [WorkoutLoggingService],
})
export class WorkoutLoggingModule {}
