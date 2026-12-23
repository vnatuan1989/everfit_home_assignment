import {
  API_UNIT_KG,
  API_UNIT_KG_REPS,
  API_UNIT_REPS,
  PR_METRIC_TYPES,
  PR_UNIT_KG,
  PR_UNIT_KG_REPS,
  PR_UNIT_REPS,
} from './personal-records.constants';
import {
  NewPersonalRecordResponse,
  PersistedPersonalRecord,
  PrApiUnit,
  PrMetricType,
} from './personal-records.types';

export function toNewPersonalRecordResponse(
  record: PersistedPersonalRecord,
): NewPersonalRecordResponse {
  return {
    exerciseId: record.exerciseId,
    metricType: toMetricType(record.metricType),
    value: Number(record.bestValue.toString()),
    unit: toApiUnit(record.unit),
    achievedAt: record.achievedAt.toISOString(),
  };
}

function toMetricType(value: string): PrMetricType {
  if ((PR_METRIC_TYPES as readonly string[]).includes(value)) {
    return value as PrMetricType;
  }

  throw new Error(`Unsupported personal record metric type '${value}'`);
}

function toApiUnit(unit: string): PrApiUnit {
  if (unit === PR_UNIT_KG) {
    return API_UNIT_KG;
  }

  if (unit === PR_UNIT_KG_REPS) {
    return API_UNIT_KG_REPS;
  }

  if (unit === PR_UNIT_REPS) {
    return API_UNIT_REPS;
  }

  throw new Error(`Unsupported personal record unit '${unit}'`);
}
