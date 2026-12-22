import { Module } from '@nestjs/common';
import { ExerciseCatalogController } from './exercise-catalog.controller';
import { ExerciseCatalogService } from './exercise-catalog.service';
import { MuscleGroupsController } from './muscle-groups.controller';

@Module({
  controllers: [ExerciseCatalogController, MuscleGroupsController],
  providers: [ExerciseCatalogService],
  exports: [ExerciseCatalogService],
})
export class ExerciseCatalogModule {}
