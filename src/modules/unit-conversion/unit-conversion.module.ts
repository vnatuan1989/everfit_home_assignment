import { Module } from '@nestjs/common';
import { KgStrategy } from './kg.strategy';
import { LbStrategy } from './lb.strategy';
import { UnitConversionRegistry } from './unit-conversion.registry';
import { UnitConversionService } from './unit-conversion.service';

@Module({
  providers: [
    KgStrategy,
    LbStrategy,
    UnitConversionRegistry,
    UnitConversionService,
  ],
  exports: [UnitConversionService],
})
export class UnitConversionModule {}
