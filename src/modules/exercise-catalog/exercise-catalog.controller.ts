import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ListExercisesResponseDto } from './catalog-exercise-response.dto';
import { ExerciseCatalogService } from './exercise-catalog.service';
import { ListExercisesQueryDto } from './list-exercises-query.dto';

@ApiTags('exercise-catalog')
@Controller('api/v1/exercises')
export class ExerciseCatalogController {
  constructor(
    private readonly exerciseCatalogService: ExerciseCatalogService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List active exercises from the controlled catalog',
  })
  @ApiOkResponse({ type: ListExercisesResponseDto })
  async listExercises(
    @Query() query: ListExercisesQueryDto,
  ): Promise<ListExercisesResponseDto> {
    const data = await this.exerciseCatalogService.searchActive({
      search: query.search,
      muscleGroup: query.muscleGroup,
      exerciseType: query.exerciseType,
    });

    return { data };
  }
}
