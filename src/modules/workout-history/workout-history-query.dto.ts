import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DEFAULT_DISPLAY_UNIT,
  INTEGER_STRING_PATTERN,
  MAX_CURSOR_LENGTH,
  MAX_EXERCISE_NAME_LENGTH,
  MAX_MUSCLE_GROUP_FILTER_LENGTH,
  MAX_PAGE_LIMIT,
  MIN_PAGE_LIMIT,
} from './workout-history.constants';

export class WorkoutHistoryQueryDto {
  @ApiPropertyOptional({
    description:
      'Case-insensitive partial match against exercise_name_snapshot',
    maxLength: MAX_EXERCISE_NAME_LENGTH,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(MAX_EXERCISE_NAME_LENGTH)
  exerciseName?: string;

  @ApiPropertyOptional({
    description: 'Muscle group code or UUID',
    example: 'CHEST',
    maxLength: MAX_MUSCLE_GROUP_FILTER_LENGTH,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(MAX_MUSCLE_GROUP_FILTER_LENGTH)
  muscleGroup?: string;

  @ApiPropertyOptional({
    description:
      'Inclusive start bound. Date-only values use [startOfUtcDay, nextUtcDayStart).',
    example: '2026-12-21',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  fromDate?: string;

  @ApiPropertyOptional({
    description:
      'Inclusive end bound. Date-only values use [startOfUtcDay, nextUtcDayStart).',
    example: '2026-12-21',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  toDate?: string;

  @ApiPropertyOptional({
    description: 'Target display unit for converted set weights',
    default: DEFAULT_DISPLAY_UNIT,
    example: 'kg',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  unit?: string;

  @ApiPropertyOptional({
    description: 'Page size',
    default: 20,
    minimum: MIN_PAGE_LIMIT,
    maximum: MAX_PAGE_LIMIT,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseStrictInteger(value))
  @IsInt()
  @Min(MIN_PAGE_LIMIT)
  @Max(MAX_PAGE_LIMIT)
  limit?: number;

  @ApiPropertyOptional({
    description: 'Opaque Base64URL pagination cursor',
    maxLength: MAX_CURSOR_LENGTH,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_CURSOR_LENGTH)
  cursor?: string;
}

function parseStrictInteger(value: unknown): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  if (typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string' && INTEGER_STRING_PATTERN.test(value)) {
    return Number(value);
  }

  return value;
}
