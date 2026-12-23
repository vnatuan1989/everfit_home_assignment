import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { MAX_DELETION_REASON_LENGTH } from './workout-logging.constants';

export class DeleteWorkoutDto {
  @ApiPropertyOptional({ example: '550e8400-e29b-41d4-a716-446655440000' })
  @IsOptional()
  @IsUUID('4')
  deletedBy?: string;

  @ApiPropertyOptional({ example: 'Logged wrong weight by mistake' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(MAX_DELETION_REASON_LENGTH)
  deletionReason?: string;
}
