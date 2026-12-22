import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { UnitConversionStrategy } from './unit-conversion-strategy.interface';

@Injectable()
export class KgStrategy implements UnitConversionStrategy {
  readonly unit = 'kg';

  toKg(value: Decimal): Decimal {
    return value;
  }

  fromKg(weightKg: Decimal): Decimal {
    return weightKg;
  }
}
