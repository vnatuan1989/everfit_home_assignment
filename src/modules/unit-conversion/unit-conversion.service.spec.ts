import { BadRequestException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { KgStrategy } from './kg.strategy';
import { LbStrategy } from './lb.strategy';
import { UnitConversionRegistry } from './unit-conversion.registry';
import { UnitConversionService } from './unit-conversion.service';
import { UnitConversionStrategy } from './unit-conversion-strategy.interface';

const STONE_TO_KG_FACTOR = '6.35029318';

class StoneStrategy implements UnitConversionStrategy {
  readonly unit = 'stone';

  toKg(value: Decimal): Decimal {
    return value.times(STONE_TO_KG_FACTOR);
  }

  fromKg(weightKg: Decimal): Decimal {
    return weightKg.div(STONE_TO_KG_FACTOR);
  }
}

describe('UnitConversionService', () => {
  let unitConversionService: UnitConversionService;

  beforeEach(() => {
    const unitConversionRegistry = new UnitConversionRegistry(
      new KgStrategy(),
      new LbStrategy(),
    );
    unitConversionService = new UnitConversionService(unitConversionRegistry);
  });

  it('converts kg to kg without changing the stored value', () => {
    const actualKg = unitConversionService.toKg('80.125', 'kg');

    expect(actualKg.toFixed(4)).toBe('80.1250');
  });

  it('converts lb to kg with exact decimal precision', () => {
    const actualKg = unitConversionService.toKg('1', 'lb');
    const expectedKg = new Decimal('0.45359237').toDecimalPlaces(
      4,
      Decimal.ROUND_HALF_UP,
    );

    expect(actualKg.toFixed(4)).toBe(expectedKg.toFixed(4));
    expect(actualKg.toFixed(4)).toBe('0.4536');
  });

  it('round-trips kg to lb and back using decimal math', () => {
    const inputKg = '100';
    const displayLb = unitConversionService.fromKg(inputKg, 'lb', 4);
    const actualKg = unitConversionService.toKg(displayLb.toFixed(4), 'lb');

    expect(displayLb.toFixed(4)).toBe('220.4623');
    expect(actualKg.toFixed(4)).toBe('100.0000');
  });

  it('registers a custom stone strategy at runtime', () => {
    unitConversionService.registerStrategy(new StoneStrategy());

    const actualKg = unitConversionService.toKg('1', 'STONE');
    const supportedUnits = unitConversionService.getSupportedUnits();

    expect(actualKg.toFixed(4)).toBe('6.3503');
    expect(supportedUnits).toEqual(['kg', 'lb', 'stone']);
  });

  it('rejects prototype-pollution unit keys', () => {
    expect(() => unitConversionService.toKg('10', '__proto__')).toThrow(
      BadRequestException,
    );
    expect(() => unitConversionService.toKg('10', 'constructor')).toThrow(
      BadRequestException,
    );
    expect(() => unitConversionService.toKg('10', 'toString')).toThrow(
      BadRequestException,
    );
  });

  it('rejects empty, unknown, negative, NaN, and Infinity inputs', () => {
    expect(() => unitConversionService.toKg('10', '   ')).toThrow(
      BadRequestException,
    );
    expect(() => unitConversionService.toKg('10', 'oz')).toThrow(
      BadRequestException,
    );
    expect(() => unitConversionService.toKg('-1', 'kg')).toThrow(
      BadRequestException,
    );
    expect(() => unitConversionService.toKg('NaN', 'kg')).toThrow(
      BadRequestException,
    );
    expect(() => unitConversionService.toKg('Infinity', 'kg')).toThrow(
      BadRequestException,
    );
    expect(() => unitConversionService.toKg(Number.NaN, 'kg')).toThrow(
      BadRequestException,
    );
    expect(() =>
      unitConversionService.toKg(Number.POSITIVE_INFINITY, 'kg'),
    ).toThrow(BadRequestException);
    expect(() =>
      unitConversionService.toKg(Number.NEGATIVE_INFINITY, 'kg'),
    ).toThrow(BadRequestException);
    expect(() => unitConversionService.fromKg('10', 'lb', 2.5)).toThrow(
      BadRequestException,
    );
  });

  it('normalizes units case-insensitively', () => {
    expect(unitConversionService.normalizeUnit(' Lb ')).toBe('lb');
    expect(unitConversionService.getSupportedUnits()).toEqual(['kg', 'lb']);
  });
});
