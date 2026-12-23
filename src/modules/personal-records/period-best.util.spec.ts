import { calculatePeriodDelta } from './period-best.util';

describe('calculatePeriodDelta', () => {
  it('returns a positive delta and percent for improvement', () => {
    expect(calculatePeriodDelta('100.00', '95.00')).toEqual({
      delta: '5.00',
      deltaPercent: '5.26',
    });
  });

  it('returns a negative delta and percent for regression', () => {
    expect(calculatePeriodDelta('90.00', '100.00')).toEqual({
      delta: '-10.00',
      deltaPercent: '-10.00',
    });
  });

  it('returns zero delta when values are unchanged', () => {
    expect(calculatePeriodDelta('80.00', '80.00')).toEqual({
      delta: '0.00',
      deltaPercent: '0.00',
    });
  });

  it('returns null delta fields when either period is empty', () => {
    expect(calculatePeriodDelta(null, '80.00')).toEqual({
      delta: null,
      deltaPercent: null,
    });
    expect(calculatePeriodDelta('80.00', null)).toEqual({
      delta: null,
      deltaPercent: null,
    });
  });

  it('avoids divide-by-zero when the previous baseline is zero', () => {
    expect(calculatePeriodDelta('10.00', '0.00')).toEqual({
      delta: '10.00',
      deltaPercent: null,
    });
  });
});
