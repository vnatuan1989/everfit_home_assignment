import { BadRequestException, Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { UnitConversionRegistry } from './unit-conversion.registry';
import { UnitConversionStrategy } from './unit-conversion-strategy.interface';
import {
  MAX_DISPLAY_DECIMAL_PLACES,
  WEIGHT_KG_DECIMAL_PLACES,
} from './unit-conversion.constants';

@Injectable()
export class UnitConversionService {
  constructor(
    private readonly unitConversionRegistry: UnitConversionRegistry,
  ) {}

  toKg(value: string | number, unit: string): Decimal {
    const parsedValue = this.parseNonNegativeDecimal(value, 'value');
    const strategy = this.unitConversionRegistry.getStrategy(unit);
    return strategy
      .toKg(parsedValue)
      .toDecimalPlaces(WEIGHT_KG_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);
  }

  fromKg(
    weightKg: string | number,
    targetUnit: string,
    decimals: number,
  ): Decimal {
    const parsedWeightKg = this.parseNonNegativeDecimal(weightKg, 'weightKg');
    this.assertDisplayDecimals(decimals);
    const strategy = this.unitConversionRegistry.getStrategy(targetUnit);
    return strategy
      .fromKg(parsedWeightKg)
      .toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  }

  normalizeUnit(unit: string): string {
    return this.unitConversionRegistry.normalizeUnit(unit);
  }

  getSupportedUnits(): string[] {
    return this.unitConversionRegistry.getSupportedUnits();
  }

  registerStrategy(strategy: UnitConversionStrategy): void {
    this.unitConversionRegistry.registerStrategy(strategy);
  }

  private parseNonNegativeDecimal(
    value: string | number,
    fieldName: string,
  ): Decimal {
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || value < 0) {
        throw new BadRequestException(
          `${fieldName} must be a finite number greater than or equal to 0`,
        );
      }

      return new Decimal(value.toString());
    }

    if (typeof value !== 'string') {
      throw new BadRequestException(
        `${fieldName} must be a finite number greater than or equal to 0`,
      );
    }

    const trimmedValue = value.trim();
    if (trimmedValue.length === 0) {
      throw new BadRequestException(
        `${fieldName} must be a finite number greater than or equal to 0`,
      );
    }

    let parsedValue: Decimal;
    try {
      parsedValue = new Decimal(trimmedValue);
    } catch {
      throw new BadRequestException(
        `${fieldName} must be a finite number greater than or equal to 0`,
      );
    }

    if (
      parsedValue.isNaN() ||
      !parsedValue.isFinite() ||
      parsedValue.isNegative()
    ) {
      throw new BadRequestException(
        `${fieldName} must be a finite number greater than or equal to 0`,
      );
    }

    return parsedValue;
  }

  private assertDisplayDecimals(decimals: number): void {
    if (
      !Number.isInteger(decimals) ||
      decimals < 0 ||
      decimals > MAX_DISPLAY_DECIMAL_PLACES
    ) {
      throw new BadRequestException(
        `decimals must be an integer between 0 and ${MAX_DISPLAY_DECIMAL_PLACES}`,
      );
    }
  }
}
