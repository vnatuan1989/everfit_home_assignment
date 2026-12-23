import { BadRequestException } from '@nestjs/common';
import { KgStrategy } from '../unit-conversion/kg.strategy';
import { LbStrategy } from '../unit-conversion/lb.strategy';
import { UnitConversionRegistry } from '../unit-conversion/unit-conversion.registry';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import {
  METRIC_ESTIMATED_1RM,
  METRIC_MAX_REPS,
  METRIC_MAX_SESSION_REPS,
  METRIC_MAX_SET_VOLUME,
  METRIC_MAX_WEIGHT,
} from './personal-records.constants';
import { convertMetricForDisplay, resolveDisplayUnit } from './pr-display.util';

describe('pr-display.util', () => {
  const unitConversionService = new UnitConversionService(
    new UnitConversionRegistry(new KgStrategy(), new LbStrategy()),
  );

  it('keeps kg weight metrics unchanged and converts them to lb', () => {
    expect(
      convertMetricForDisplay(
        METRIC_MAX_WEIGHT,
        '100.0000',
        'KG',
        'kg',
        unitConversionService,
      ),
    ).toEqual({ value: 100, unit: 'kg' });

    expect(
      convertMetricForDisplay(
        METRIC_ESTIMATED_1RM,
        '116.6667',
        'KG',
        'lb',
        unitConversionService,
      ).unit,
    ).toBe('lb');
  });

  it('converts MAX_SET_VOLUME to kg_reps or lb_reps', () => {
    expect(
      convertMetricForDisplay(
        METRIC_MAX_SET_VOLUME,
        '800.0000',
        'KG_REPS',
        'kg',
        unitConversionService,
      ),
    ).toEqual({ value: 800, unit: 'kg_reps' });

    expect(
      convertMetricForDisplay(
        METRIC_MAX_SET_VOLUME,
        '800.0000',
        'KG_REPS',
        'lb',
        unitConversionService,
      ).unit,
    ).toBe('lb_reps');
  });

  it('keeps bodyweight metrics in reps regardless of display unit', () => {
    expect(
      convertMetricForDisplay(
        METRIC_MAX_REPS,
        '12.0000',
        'REPS',
        'lb',
        unitConversionService,
      ),
    ).toEqual({ value: 12, unit: 'reps' });
    expect(
      convertMetricForDisplay(
        METRIC_MAX_SESSION_REPS,
        '30.0000',
        'REPS',
        'kg',
        unitConversionService,
      ),
    ).toEqual({ value: 30, unit: 'reps' });
  });

  it('rejects unsupported display units', () => {
    expect(() => resolveDisplayUnit('stone', unitConversionService)).toThrow(
      BadRequestException,
    );
  });
});
