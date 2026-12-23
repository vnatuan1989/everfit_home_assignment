import { ApiProperty } from '@nestjs/swagger';

export class WorkoutHistorySetResponseDto {
  @ApiProperty({ example: 1 })
  setNumber!: number;

  @ApiProperty({ example: 10 })
  reps!: number;

  @ApiProperty({ example: 100 })
  weight!: number;

  @ApiProperty({ example: 'kg' })
  unit!: string;

  @ApiProperty({ example: 100 })
  originalWeight!: number;

  @ApiProperty({ example: 'kg' })
  originalUnit!: string;
}

export class WorkoutHistoryExerciseResponseDto {
  @ApiProperty({ example: '11111111-2222-4333-8444-555555555555' })
  id!: string;

  @ApiProperty({ example: 'a1b2c3d4-e5f6-4789-abcd-1234567890ab' })
  exerciseId!: string;

  @ApiProperty({ example: 'Barbell Bench Press' })
  exerciseName!: string;

  @ApiProperty({ example: 'WEIGHTED' })
  exerciseType!: string;

  @ApiProperty({ example: 1 })
  position!: number;

  @ApiProperty({ type: [WorkoutHistorySetResponseDto] })
  sets!: WorkoutHistorySetResponseDto[];
}

export class WorkoutHistorySessionResponseDto {
  @ApiProperty({ example: '9f8e7d6c-5b4a-4321-8765-abcdef123456' })
  id!: string;

  @ApiProperty({ example: '2026-12-21T01:00:00.000Z' })
  workoutDate!: string;

  @ApiProperty({ example: 'MANUAL' })
  sourceType!: string;

  @ApiProperty({ type: [WorkoutHistoryExerciseResponseDto] })
  exercises!: WorkoutHistoryExerciseResponseDto[];
}

export class WorkoutHistoryPaginationDto {
  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: true })
  hasMore!: boolean;

  @ApiProperty({
    nullable: true,
    example:
      'eyJ3b3Jrb3V0RGF0ZSI6IjIwMjYtMTItMjFUMDE6MDA6MDAuMDAwWiIsImlkIjoiOWY4ZTdkNmMtNWI0YS00MzIxLTg3NjUtYWJjZGVmMTIzNDU2In0',
  })
  nextCursor!: string | null;
}

export class WorkoutHistoryResponseDto {
  @ApiProperty({ type: [WorkoutHistorySessionResponseDto] })
  data!: WorkoutHistorySessionResponseDto[];

  @ApiProperty({ type: WorkoutHistoryPaginationDto })
  pagination!: WorkoutHistoryPaginationDto;

  @ApiProperty({
    nullable: true,
    example: null,
  })
  message!: string | null;
}
