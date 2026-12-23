import Decimal from 'decimal.js';
import { UnitConversionService } from '../unit-conversion/unit-conversion.service';
import {
  API_UNIT_KG,
  API_UNIT_KG_REPS,
  API_UNIT_LB,
  API_UNIT_LB_REPS,
  API_UNIT_REPS,
  DEFAULT_DISPLAY_UNIT,
  DISPLAY_DECIMAL_PLACES,
  METRIC_ESTIMATED_1RM,
  METRIC_MAX_REPS,
  METRIC_MAX_SESSION_REPS,
  METRIC_MAX_SET_VOLUME,
  METRIC_MAX_WEIGHT,
  PR_UNIT_REPS,
} from './personal-records.constants';
import { throwUnsupportedUnit } from './personal-records.errors';
import { PrApiUnit, PrMetricType } from './personal-records.types';

export function resolveDisplayUnit(
  unit: string | undefined,
  unitConversionService: UnitConversionService,
): string {
  const requestedUnit =
    unit && unit.trim().length > 0 ? unit : DEFAULT_DISPLAY_UNIT;

  let normalizedUnit: string;
  try {
    normalizedUnit = unitConversionService.normalizeUnit(requestedUnit);
  } catch {
    throwUnsupportedUnit(
      `Unsupported unit. Supported units: ${unitConversionService.getSupportedUnits().join(', ')}`,
    );
  }

  if (!unitConversionService.getSupportedUnits().includes(normalizedUnit)) {
    throwUnsupportedUnit(
      `Unsupported unit '${normalizedUnit}'. Supported units: ${unitConversionService.getSupportedUnits().join(', ')}`,
    );
  }

  return normalizedUnit;
}

export function convertMetricForDisplay(
  metricType: PrMetricType,
  storedValue: string,
  storedUnit: string,
  displayUnit: string,
  unitConversionService: UnitConversionService,
): { value: number; unit: PrApiUnit } {
  if (
    metricType === METRIC_MAX_REPS ||
    metricType === METRIC_MAX_SESSION_REPS ||
    storedUnit === PR_UNIT_REPS
  ) {
    return {
      value: new Decimal(storedValue)
        .toDecimalPlaces(DISPLAY_DECIMAL_PLACES, Decimal.ROUND_HALF_UP)
        .toNumber(),
      unit: API_UNIT_REPS,
    };
  }

  const converted = unitConversionService.fromKg(
    storedValue,
    displayUnit,
    DISPLAY_DECIMAL_PLACES,
  );

  if (metricType === METRIC_MAX_SET_VOLUME) {
    return {
      value: converted.toNumber(),
      unit: displayUnit === API_UNIT_LB ? API_UNIT_LB_REPS : API_UNIT_KG_REPS,
    };
  }

  if (metricType === METRIC_MAX_WEIGHT || metricType === METRIC_ESTIMATED_1RM) {
    return {
      value: converted.toNumber(),
      unit: displayUnit === API_UNIT_LB ? API_UNIT_LB : API_UNIT_KG,
    };
  }

  return {
    value: converted.toNumber(),
    unit: displayUnit === API_UNIT_LB ? API_UNIT_LB : API_UNIT_KG,
  };
}
