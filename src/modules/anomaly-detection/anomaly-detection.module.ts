import { Module } from '@nestjs/common';
import { AnomalyDetectionRepository } from './anomaly-detection.repository';
import { AnomalyDetectionService } from './anomaly-detection.service';

@Module({
  providers: [AnomalyDetectionRepository, AnomalyDetectionService],
  exports: [AnomalyDetectionService],
})
export class AnomalyDetectionModule {}
