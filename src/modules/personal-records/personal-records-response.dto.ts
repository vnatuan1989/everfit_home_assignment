import { ApiProperty } from '@nestjs/swagger';

export class PersonalRecordMetricDto {
  @ApiProperty({ example: 100 })
  value!: number;

  @ApiProperty({ example: 'kg' })
  unit!: string;

  @ApiProperty({ example: '2026-12-10T08:00:00.000Z' })
  achievedAt!: string;

  @ApiProperty({ example: '9f8e7d6c-5b4a-4321-8765-abcdef123456' })
  sourceSessionId!: string;

  @ApiProperty({
    nullable: true,
    example: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
  })
  sourceSetId!: string | null;
}

export class PersonalRecordExerciseDto {
  @ApiProperty()
  exerciseId!: string;

  @ApiProperty()
  exerciseCode!: string;

  @ApiProperty()
  exerciseName!: string;

  @ApiProperty({ enum: ['WEIGHTED', 'BODYWEIGHT'] })
  exerciseType!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  metrics!: Record<string, PersonalRecordMetricDto>;
}

export class PersonalRecordsSnapshotResponseDto {
  @ApiProperty()
  userId!: string;

  @ApiProperty({ example: 'kg' })
  displayUnit!: string;

  @ApiProperty({
    type: [PersonalRecordExerciseDto],
    nullable: true,
  })
  records!: PersonalRecordExerciseDto[] | null;

  @ApiProperty({ nullable: true })
  message!: string | null;
}

export class PersonalRecordHistoryItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  metricType!: string;

  @ApiProperty()
  value!: number;

  @ApiProperty()
  unit!: string;

  @ApiProperty()
  achievedAt!: string;

  @ApiProperty()
  sourceSessionId!: string;

  @ApiProperty({ nullable: true })
  sourceSetId!: string | null;

  @ApiProperty({ nullable: true })
  invalidatedAt!: string | null;
}

export class PersonalRecordsHistoryResponseDto {
  @ApiProperty()
  userId!: string;

  @ApiProperty()
  exerciseId!: string;

  @ApiProperty()
  displayUnit!: string;

  @ApiProperty({ type: [PersonalRecordHistoryItemDto] })
  data!: PersonalRecordHistoryItemDto[];

  @ApiProperty({ nullable: true })
  message!: string | null;
}

export class PeriodBoundDto {
  @ApiProperty()
  from!: string;

  @ApiProperty()
  to!: string;
}

export class PeriodBestValueDto {
  @ApiProperty()
  value!: number;

  @ApiProperty()
  achievedAt!: string;

  @ApiProperty()
  sourceSessionId!: string;
}

export class PeriodBestComparisonMetricDto {
  @ApiProperty({ type: PeriodBestValueDto, nullable: true })
  current!: PeriodBestValueDto | null;

  @ApiProperty({ type: PeriodBestValueDto, nullable: true })
  previous!: PeriodBestValueDto | null;

  @ApiProperty({ nullable: true })
  delta!: number | null;

  @ApiProperty({ nullable: true })
  deltaPercent!: number | null;

  @ApiProperty()
  isAllTimePR!: boolean;
}

export class PersonalRecordsCompareResponseDto {
  @ApiProperty()
  userId!: string;

  @ApiProperty()
  exerciseId!: string;

  @ApiProperty()
  exerciseName!: string;

  @ApiProperty()
  displayUnit!: string;

  @ApiProperty({ type: PeriodBoundDto })
  currentPeriod!: PeriodBoundDto;

  @ApiProperty({ type: PeriodBoundDto })
  previousPeriod!: PeriodBoundDto;

  @ApiProperty({ type: 'object', additionalProperties: true })
  comparison!: Record<string, PeriodBestComparisonMetricDto>;

  @ApiProperty({ nullable: true })
  message!: string | null;
}
