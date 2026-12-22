import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { CreateWorkoutExerciseDto } from './create-workout-exercise.dto';
import {
  DEFAULT_SOURCE_TYPE,
  MAX_EXERCISES_PER_SESSION,
  SOURCE_TYPES,
} from './workout-logging.constants';
import { SourceType } from './workout-logging.types';

export class CreateWorkoutDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  @IsUUID('4')
  userId!: string;

  @ApiProperty({ example: '2026-12-21T08:00:00+07:00' })
  @IsString()
  workoutDate!: string;

  @ApiPropertyOptional({
    enum: SOURCE_TYPES,
    default: DEFAULT_SOURCE_TYPE,
  })
  @IsOptional()
  @IsIn(SOURCE_TYPES)
  sourceType?: SourceType;

  @ApiProperty({ type: [CreateWorkoutExerciseDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_EXERCISES_PER_SESSION)
  @ValidateNested({ each: true })
  @Type(() => CreateWorkoutExerciseDto)
  exercises!: CreateWorkoutExerciseDto[];
}
