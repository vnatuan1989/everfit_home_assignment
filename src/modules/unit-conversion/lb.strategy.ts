import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { LB_TO_KG_FACTOR } from './unit-conversion.constants';
import { UnitConversionStrategy } from './unit-conversion-strategy.interface';

@Injectable()
export class LbStrategy implements UnitConversionStrategy {
  readonly unit = 'lb';

  toKg(value: Decimal): Decimal {
    return value.times(LB_TO_KG_FACTOR);
  }

  fromKg(weightKg: Decimal): Decimal {
    return weightKg.div(LB_TO_KG_FACTOR);
  }
}
