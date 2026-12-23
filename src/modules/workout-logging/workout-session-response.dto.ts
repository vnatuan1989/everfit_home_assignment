import { ApiProperty } from '@nestjs/swagger';
import { AnomalyFlag } from '../anomaly-detection/anomaly-detection.types';
import { NewPersonalRecordResponse } from '../personal-records/personal-records.types';
import {
  LoggedWorkoutExercise,
  LoggedWorkoutSession,
  LoggedWorkoutSet,
  SourceType,
} from './workout-logging.types';

export class LoggedWorkoutSetDto implements LoggedWorkoutSet {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  setNumber!: number;

  @ApiProperty()
  reps!: number;

  @ApiProperty()
  originalWeight!: number;

  @ApiProperty()
  originalUnit!: string;

  @ApiProperty()
  weightKg!: number;
}

export class LoggedWorkoutExerciseDto implements LoggedWorkoutExercise {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  exerciseId!: string;

  @ApiProperty()
  exerciseCode!: string;

  @ApiProperty()
  exerciseName!: string;

  @ApiProperty({ enum: ['WEIGHTED', 'BODYWEIGHT'] })
  exerciseType!: 'WEIGHTED' | 'BODYWEIGHT';

  @ApiProperty()
  position!: number;

  @ApiProperty({ type: [LoggedWorkoutSetDto] })
  sets!: LoggedWorkoutSetDto[];
}

export class WorkoutSessionResponseDto implements LoggedWorkoutSession {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  userId!: string;

  @ApiProperty()
  workoutDate!: string;

  @ApiProperty({ enum: ['MANUAL', 'AI_ASSISTED', 'IMPORTED'] })
  sourceType!: SourceType;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty({ type: [LoggedWorkoutExerciseDto] })
  exercises!: LoggedWorkoutExerciseDto[];

  @ApiProperty({ type: 'array', items: { type: 'object' } })
  newPersonalRecords!: NewPersonalRecordResponse[];

  @ApiProperty({ type: 'array', items: { type: 'object' } })
  anomaliesFlagged!: AnomalyFlag[];
}
