import { Module } from '@nestjs/common';
import { ExerciseCatalogModule } from '../exercise-catalog/exercise-catalog.module';
import { UnitConversionModule } from '../unit-conversion/unit-conversion.module';
import { WorkoutLoggingController } from './workout-logging.controller';
import { WorkoutLoggingService } from './workout-logging.service';

@Module({
  imports: [ExerciseCatalogModule, UnitConversionModule],
  controllers: [WorkoutLoggingController],
  providers: [WorkoutLoggingService],
})
export class WorkoutLoggingModule {}
