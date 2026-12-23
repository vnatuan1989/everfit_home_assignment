import { Module } from '@nestjs/common';
import { UnitConversionModule } from '../unit-conversion/unit-conversion.module';
import { WorkoutHistoryController } from './workout-history.controller';
import { WorkoutHistoryService } from './workout-history.service';

@Module({
  imports: [UnitConversionModule],
  controllers: [WorkoutHistoryController],
  providers: [WorkoutHistoryService],
})
export class WorkoutHistoryModule {}
