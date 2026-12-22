import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Validate,
} from 'class-validator';
import { IsWorkoutWeightConstraint } from './is-weight.validator';
import {
  MAX_REPS,
  MAX_SET_NUMBER,
  MAX_UNIT_LENGTH,
  MIN_REPS,
  MIN_SET_NUMBER,
} from './workout-logging.constants';

export class CreateWorkoutSetDto {
  @ApiPropertyOptional({
    description: '1-based set number unique within the exercise occurrence',
    minimum: MIN_SET_NUMBER,
    maximum: MAX_SET_NUMBER,
  })
  @IsOptional()
  @IsInt()
  @Min(MIN_SET_NUMBER)
  @Max(MAX_SET_NUMBER)
  setNumber?: number;

  @ApiProperty({ example: 10, minimum: MIN_REPS, maximum: MAX_REPS })
  @IsInt()
  @Min(MIN_REPS)
  @Max(MAX_REPS)
  reps!: number;

  @ApiProperty({ example: 135 })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Validate(IsWorkoutWeightConstraint)
  weight!: number;

  @ApiProperty({ example: 'lb', maxLength: MAX_UNIT_LENGTH })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_UNIT_LENGTH)
  unit!: string;
}
