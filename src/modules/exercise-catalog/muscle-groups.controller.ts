import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ListMuscleGroupsResponseDto } from './catalog-muscle-group-response.dto';
import { ExerciseCatalogService } from './exercise-catalog.service';

@ApiTags('exercise-catalog')
@Controller('api/v1/muscle-groups')
export class MuscleGroupsController {
  constructor(
    private readonly exerciseCatalogService: ExerciseCatalogService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List active muscle groups' })
  @ApiOkResponse({ type: ListMuscleGroupsResponseDto })
  async listMuscleGroups(): Promise<ListMuscleGroupsResponseDto> {
    const data = await this.exerciseCatalogService.listActiveMuscleGroups();
    return { data };
  }
}
