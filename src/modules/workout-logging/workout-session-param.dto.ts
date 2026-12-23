import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class WorkoutSessionParamDto {
  @ApiProperty({ example: '9f8e7d6c-5b4a-4321-8765-abcdef123456' })
  @IsUUID('4')
  sessionId!: string;
}
