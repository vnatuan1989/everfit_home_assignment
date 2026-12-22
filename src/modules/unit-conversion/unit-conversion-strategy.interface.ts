import Decimal from 'decimal.js';

export interface UnitConversionStrategy {
  readonly unit: string;
  toKg(value: Decimal): Decimal;
  fromKg(weightKg: Decimal): Decimal;
}
