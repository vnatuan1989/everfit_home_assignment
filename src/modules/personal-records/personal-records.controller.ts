import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ListPersonalRecordsQueryDto } from './list-personal-records-query.dto';
import { PersonalRecordsCompareQueryDto } from './personal-records-compare-query.dto';
import { PersonalRecordsHistoryQueryDto } from './personal-records-history-query.dto';
import { PersonalRecordsQueryService } from './personal-records-query.service';
import {
  PersonalRecordsCompareResponseDto,
  PersonalRecordsHistoryResponseDto,
  PersonalRecordsSnapshotResponseDto,
} from './personal-records-response.dto';
import { PersonalRecordsUserParamDto } from './personal-records-user-param.dto';

@ApiTags('personal-records')
@Controller('api/v1/users/:userId/personal-records')
export class PersonalRecordsController {
  constructor(
    private readonly personalRecordsQueryService: PersonalRecordsQueryService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Return current active personal record snapshots for a user',
  })
  @ApiOkResponse({ type: PersonalRecordsSnapshotResponseDto })
  @ApiBadRequestResponse({
    description: 'Validation failed or unit is unsupported',
  })
  async findSnapshots(
    @Param() params: PersonalRecordsUserParamDto,
    @Query() query: ListPersonalRecordsQueryDto,
  ) {
    return this.personalRecordsQueryService.findSnapshots(params.userId, query);
  }

  @Get('history')
  @ApiOperation({
    summary: 'Return append-only personal record progression history',
  })
  @ApiOkResponse({ type: PersonalRecordsHistoryResponseDto })
  @ApiBadRequestResponse({
    description: 'Validation failed or unit is unsupported',
  })
  async findHistory(
    @Param() params: PersonalRecordsUserParamDto,
    @Query() query: PersonalRecordsHistoryQueryDto,
  ) {
    return this.personalRecordsQueryService.findHistory(params.userId, query);
  }

  @Get('compare')
  @ApiOperation({
    summary: 'Compare Period-Best performance across two time ranges',
  })
  @ApiOkResponse({ type: PersonalRecordsCompareResponseDto })
  @ApiBadRequestResponse({
    description:
      'Validation failed, unit is unsupported, or a date range is invalid',
  })
  async comparePeriods(
    @Param() params: PersonalRecordsUserParamDto,
    @Query() query: PersonalRecordsCompareQueryDto,
  ) {
    return this.personalRecordsQueryService.comparePeriods(
      params.userId,
      query,
    );
  }
}
