import { Module } from '@nestjs/common';
import { ExerciseCatalogModule } from '../exercise-catalog/exercise-catalog.module';
import { UnitConversionModule } from '../unit-conversion/unit-conversion.module';
import { PersonalRecordsController } from './personal-records.controller';
import { PersonalRecordsQueryService } from './personal-records-query.service';
import { PersonalRecordsRepository } from './personal-records.repository';
import { PersonalRecordsService } from './personal-records.service';

@Module({
  imports: [UnitConversionModule, ExerciseCatalogModule],
  controllers: [PersonalRecordsController],
  providers: [
    PersonalRecordsRepository,
    PersonalRecordsService,
    PersonalRecordsQueryService,
  ],
  exports: [PersonalRecordsService],
})
export class PersonalRecordsModule {}
