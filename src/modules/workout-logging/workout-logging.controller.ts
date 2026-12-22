import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CreateWorkoutDto } from './create-workout.dto';
import { WorkoutLoggingService } from './workout-logging.service';
import { WorkoutSessionResponseDto } from './workout-session-response.dto';

@ApiTags('workout-logging')
@Controller('api/v1/workouts')
export class WorkoutLoggingController {
  constructor(private readonly workoutLoggingService: WorkoutLoggingService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a workout session with exercises and sets atomically',
  })
  @ApiCreatedResponse({ type: WorkoutSessionResponseDto })
  @ApiBadRequestResponse({
    description: 'Validation failed or unit is unsupported',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Exercise is unknown/inactive or weight semantics are invalid',
  })
  async createWorkout(
    @Body() createWorkoutDto: CreateWorkoutDto,
  ): Promise<WorkoutSessionResponseDto> {
    return this.workoutLoggingService.logWorkoutSession(createWorkoutDto);
  }
}
