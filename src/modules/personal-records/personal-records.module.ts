import { Module } from '@nestjs/common';
import { PersonalRecordsRepository } from './personal-records.repository';
import { PersonalRecordsService } from './personal-records.service';

@Module({
  providers: [PersonalRecordsRepository, PersonalRecordsService],
  exports: [PersonalRecordsService],
})
export class PersonalRecordsModule {}
