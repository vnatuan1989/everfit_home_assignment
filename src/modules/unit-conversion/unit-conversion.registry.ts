import { BadRequestException, Injectable } from '@nestjs/common';
import { KgStrategy } from './kg.strategy';
import { LbStrategy } from './lb.strategy';
import { UnitConversionStrategy } from './unit-conversion-strategy.interface';

@Injectable()
export class UnitConversionRegistry {
  private readonly strategies = new Map<string, UnitConversionStrategy>();

  constructor(kgStrategy: KgStrategy, lbStrategy: LbStrategy) {
    this.registerStrategy(kgStrategy);
    this.registerStrategy(lbStrategy);
  }

  registerStrategy(strategy: UnitConversionStrategy): void {
    const normalizedUnit = this.normalizeUnit(strategy.unit);
    this.strategies.set(normalizedUnit, strategy);
  }

  getStrategy(unit: string): UnitConversionStrategy {
    const normalizedUnit = this.normalizeUnit(unit);
    const strategy = this.strategies.get(normalizedUnit);

    if (!strategy) {
      throw new BadRequestException(
        `Unsupported unit '${normalizedUnit}'. Supported units: ${this.getSupportedUnits().join(', ')}`,
      );
    }

    return strategy;
  }

  normalizeUnit(unit: string): string {
    if (typeof unit !== 'string') {
      throw new BadRequestException(
        `Unit is required. Supported units: ${this.getSupportedUnits().join(', ')}`,
      );
    }

    const normalizedUnit = unit.trim().toLowerCase();
    if (normalizedUnit.length === 0) {
      throw new BadRequestException(
        `Unit is required. Supported units: ${this.getSupportedUnits().join(', ')}`,
      );
    }

    return normalizedUnit;
  }

  getSupportedUnits(): string[] {
    return [...this.strategies.keys()].sort();
  }
}
