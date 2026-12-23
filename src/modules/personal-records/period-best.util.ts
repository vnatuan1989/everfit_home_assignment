import Decimal from 'decimal.js';
import { DELTA_PERCENT_DECIMAL_PLACES } from './personal-records.constants';

export function calculatePeriodDelta(
  currentValue: string | null,
  previousValue: string | null,
): { delta: string | null; deltaPercent: string | null } {
  if (currentValue === null || previousValue === null) {
    return { delta: null, deltaPercent: null };
  }

  const current = new Decimal(currentValue);
  const previous = new Decimal(previousValue);
  const delta = current.minus(previous);

  if (previous.eq(0)) {
    return {
      delta: delta.toFixed(DELTA_PERCENT_DECIMAL_PLACES),
      deltaPercent: null,
    };
  }

  const deltaPercent = delta
    .div(previous)
    .times(100)
    .toDecimalPlaces(DELTA_PERCENT_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);

  return {
    delta: delta.toFixed(DELTA_PERCENT_DECIMAL_PLACES),
    deltaPercent: deltaPercent.toFixed(DELTA_PERCENT_DECIMAL_PLACES),
  };
}
