import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Response } from 'express';
import { CreateWorkoutDto } from './create-workout.dto';
import { IDEMPOTENCY_REPLAY_HEADER } from './workout-logging.constants';
import { WorkoutLoggingService } from './workout-logging.service';
import { WorkoutSessionResponseDto } from './workout-session-response.dto';

@ApiTags('workout-logging')
@Controller('api/v1/workouts')
export class WorkoutLoggingController {
  constructor(private readonly workoutLoggingService: WorkoutLoggingService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional client key for safe retries, max 128 characters',
  })
  @ApiOperation({
    summary: 'Create a workout session with exercises and sets atomically',
  })
  @ApiCreatedResponse({ type: WorkoutSessionResponseDto })
  @ApiBadRequestResponse({
    description: 'Validation failed, unit is unsupported, or key is invalid',
  })
  @ApiConflictResponse({
    description:
      'Idempotency key payload mismatch or request still in progress',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Exercise is unknown/inactive or weight semantics are invalid',
  })
  async createWorkout(
    @Body() createWorkoutDto: CreateWorkoutDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<WorkoutSessionResponseDto> {
    const result = await this.workoutLoggingService.logWorkoutSession(
      createWorkoutDto,
      idempotencyKey,
    );

    response.status(result.statusCode);
    if (result.isReplay) {
      response.setHeader(IDEMPOTENCY_REPLAY_HEADER, 'true');
    }

    return result.body;
  }
}
