import { ApiProperty } from '@nestjs/swagger';
import {
  CatalogExercise,
  CatalogMuscleGroupMapping,
  ExerciseType,
  MuscleRole,
} from './exercise-catalog.types';

export class CatalogMuscleGroupMappingDto implements CatalogMuscleGroupMapping {
  @ApiProperty({ example: 'CHEST' })
  code!: string;

  @ApiProperty({ example: 'Chest' })
  name!: string;

  @ApiProperty({ enum: ['PRIMARY', 'SECONDARY'], example: 'PRIMARY' })
  role!: MuscleRole;
}

export class CatalogExerciseDto implements CatalogExercise {
  @ApiProperty({ example: 'a1b2c3d4-e5f6-4789-abcd-1234567890ab' })
  id!: string;

  @ApiProperty({ example: 'BARBELL_BENCH_PRESS' })
  code!: string;

  @ApiProperty({ example: 'Barbell Bench Press' })
  name!: string;

  @ApiProperty({ enum: ['WEIGHTED', 'BODYWEIGHT'], example: 'WEIGHTED' })
  exerciseType!: ExerciseType;

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiProperty({ type: [CatalogMuscleGroupMappingDto] })
  muscleGroups!: CatalogMuscleGroupMappingDto[];
}

export class ListExercisesResponseDto {
  @ApiProperty({ type: [CatalogExerciseDto] })
  data!: CatalogExerciseDto[];
}
