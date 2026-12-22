import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CreateWorkoutSetDto } from './create-workout-set.dto';
import {
  MAX_EXERCISE_CODE_LENGTH,
  MAX_EXERCISE_NAME_LENGTH,
  MAX_POSITION,
  MAX_SETS_PER_EXERCISE,
  MIN_POSITION,
} from './workout-logging.constants';

export class CreateWorkoutExerciseDto {
  @ApiPropertyOptional({
    example: 'a1b2c3d4-e5f6-4789-abcd-1234567890ab',
  })
  @IsOptional()
  @IsUUID('4')
  exerciseId?: string;

  @ApiPropertyOptional({ example: 'BARBELL_BENCH_PRESS' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_EXERCISE_CODE_LENGTH)
  exerciseCode?: string;

  @ApiPropertyOptional({ example: 'Barbell Bench Press' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_EXERCISE_NAME_LENGTH)
  exerciseName?: string;

  @ApiPropertyOptional({
    description: '1-based unique position within the session',
    minimum: MIN_POSITION,
    maximum: MAX_POSITION,
  })
  @IsOptional()
  @IsInt()
  @Min(MIN_POSITION)
  @Max(MAX_POSITION)
  position?: number;

  @ApiProperty({ type: [CreateWorkoutSetDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SETS_PER_EXERCISE)
  @ValidateNested({ each: true })
  @Type(() => CreateWorkoutSetDto)
  sets!: CreateWorkoutSetDto[];
}
