import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID } from 'class-validator';
import { DEFAULT_DISPLAY_UNIT } from './personal-records.constants';

export class PersonalRecordsCompareQueryDto {
  @ApiProperty({ example: 'a1b2c3d4-e5f6-4789-abcd-1234567890ab' })
  @IsUUID('4')
  exerciseId!: string;

  @ApiProperty({ example: '2026-12-01' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  currentFrom!: string;

  @ApiProperty({ example: '2026-12-31' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  currentTo!: string;

  @ApiProperty({ example: '2026-11-01' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  previousFrom!: string;

  @ApiProperty({ example: '2026-11-30' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  previousTo!: string;

  @ApiPropertyOptional({ default: DEFAULT_DISPLAY_UNIT, example: 'kg' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  unit?: string;
}
