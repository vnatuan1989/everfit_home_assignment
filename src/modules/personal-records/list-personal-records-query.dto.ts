import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  DEFAULT_DISPLAY_UNIT,
  MAX_EXERCISE_CODE_LENGTH,
} from './personal-records.constants';

export class ListPersonalRecordsQueryDto {
  @ApiPropertyOptional({ example: 'a1b2c3d4-e5f6-4789-abcd-1234567890ab' })
  @IsOptional()
  @IsUUID('4')
  exerciseId?: string;

  @ApiPropertyOptional({ example: 'BARBELL_BENCH_PRESS' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(MAX_EXERCISE_CODE_LENGTH)
  exerciseCode?: string;

  @ApiPropertyOptional({ default: DEFAULT_DISPLAY_UNIT, example: 'kg' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  unit?: string;
}
