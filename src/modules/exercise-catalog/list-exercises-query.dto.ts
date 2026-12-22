import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ExerciseType } from './exercise-catalog.types';

const MAX_SEARCH_LENGTH = 150;
const MAX_MUSCLE_GROUP_FILTER_LENGTH = 50;
const EXERCISE_TYPES: ExerciseType[] = ['WEIGHTED', 'BODYWEIGHT'];

export class ListExercisesQueryDto {
  @ApiPropertyOptional({
    description: 'Case-insensitive partial match on exercise name',
    maxLength: MAX_SEARCH_LENGTH,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_SEARCH_LENGTH)
  search?: string;

  @ApiPropertyOptional({
    description: 'Muscle group code or UUID',
    example: 'CHEST',
    maxLength: MAX_MUSCLE_GROUP_FILTER_LENGTH,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_MUSCLE_GROUP_FILTER_LENGTH)
  muscleGroup?: string;

  @ApiPropertyOptional({
    enum: EXERCISE_TYPES,
    description: 'Filter by exercise type',
  })
  @IsOptional()
  @IsIn(EXERCISE_TYPES)
  exerciseType?: ExerciseType;
}
