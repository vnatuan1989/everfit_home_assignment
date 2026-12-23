import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import {
  DEFAULT_DISPLAY_UNIT,
  PR_METRIC_TYPES,
} from './personal-records.constants';
import { PrMetricType } from './personal-records.types';

export class PersonalRecordsHistoryQueryDto {
  @ApiProperty({ example: 'a1b2c3d4-e5f6-4789-abcd-1234567890ab' })
  @IsUUID('4')
  exerciseId!: string;

  @ApiPropertyOptional({ enum: PR_METRIC_TYPES })
  @IsOptional()
  @IsIn(PR_METRIC_TYPES)
  metricType?: PrMetricType;

  @ApiPropertyOptional({ default: DEFAULT_DISPLAY_UNIT, example: 'kg' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  unit?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseOptionalBoolean(value))
  @IsBoolean()
  includeInvalidated?: boolean;
}

function parseOptionalBoolean(value: unknown): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  if (value === true || value === 'true') {
    return true;
  }

  if (value === false || value === 'false') {
    return false;
  }

  return value;
}
