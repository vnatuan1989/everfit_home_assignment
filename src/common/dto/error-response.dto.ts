import { ApiProperty } from '@nestjs/swagger';

export class ErrorDetailDto {
  @ApiProperty({ example: 'exercises[0].sets[0].weight' })
  field!: string;

  @ApiProperty({ example: 'Expected weight > 0 for WEIGHTED exercise' })
  reason!: string;
}

export class ErrorResponseDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: 'Bad Request' })
  error!: string;

  @ApiProperty({ example: 'VALIDATION_ERROR' })
  code!: string;

  @ApiProperty({ example: 'VALIDATION_ERROR' })
  errorCode!: string;

  @ApiProperty({ example: 'Validation failed' })
  message!: string;

  @ApiProperty({ type: [ErrorDetailDto] })
  details!: ErrorDetailDto[];

  @ApiProperty({ example: '3f1c2a90-6b44-4d2e-9c1a-7e8f0b12d456' })
  requestId!: string;

  @ApiProperty({ example: '2026-12-21T08:15:30.123Z' })
  timestamp!: string;

  @ApiProperty({ example: '/api/v1/workouts' })
  path!: string;
}
