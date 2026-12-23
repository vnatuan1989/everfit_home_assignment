import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { WorkoutHistoryQueryDto } from './workout-history-query.dto';
import { WorkoutHistoryResponseDto } from './workout-history-response.dto';
import { WorkoutHistoryUserParamDto } from './workout-history-user-param.dto';
import { WorkoutHistoryService } from './workout-history.service';
import { WorkoutHistoryResponse } from './workout-history.types';

@ApiTags('workout-history')
@Controller('api/v1/users/:userId/workouts')
export class WorkoutHistoryController {
  constructor(private readonly workoutHistoryService: WorkoutHistoryService) {}

  @Get()
  @ApiOperation({
    summary:
      'List active workout sessions with filters, unit conversion, and cursor pagination',
  })
  @ApiOkResponse({ type: WorkoutHistoryResponseDto })
  @ApiBadRequestResponse({
    description:
      'Validation failed, unit is unsupported, cursor is invalid, or date range is invalid',
  })
  async findHistory(
    @Param() params: WorkoutHistoryUserParamDto,
    @Query() query: WorkoutHistoryQueryDto,
  ): Promise<WorkoutHistoryResponse> {
    return this.workoutHistoryService.findHistory(params.userId, query);
  }
}
