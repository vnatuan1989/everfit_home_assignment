export const PR_VALUE_DECIMAL_PLACES = 4;
export const EPLEY_REPS_DIVISOR = 30;

export const METRIC_MAX_WEIGHT = 'MAX_WEIGHT';
export const METRIC_MAX_SET_VOLUME = 'MAX_SET_VOLUME';
export const METRIC_ESTIMATED_1RM = 'ESTIMATED_1RM';
export const METRIC_MAX_REPS = 'MAX_REPS';
export const METRIC_MAX_SESSION_REPS = 'MAX_SESSION_REPS';

export const WEIGHTED_METRIC_TYPES = [
  METRIC_MAX_WEIGHT,
  METRIC_MAX_SET_VOLUME,
  METRIC_ESTIMATED_1RM,
] as const;

export const BODYWEIGHT_METRIC_TYPES = [
  METRIC_MAX_REPS,
  METRIC_MAX_SESSION_REPS,
] as const;

export const PR_METRIC_TYPES = [
  ...WEIGHTED_METRIC_TYPES,
  ...BODYWEIGHT_METRIC_TYPES,
] as const;

export const PR_UNIT_KG = 'KG';
export const PR_UNIT_KG_REPS = 'KG_REPS';
export const PR_UNIT_REPS = 'REPS';

export const API_UNIT_KG = 'kg';
export const API_UNIT_LB = 'lb';
export const API_UNIT_KG_REPS = 'kg_reps';
export const API_UNIT_LB_REPS = 'lb_reps';
export const API_UNIT_REPS = 'reps';
export const DEFAULT_DISPLAY_UNIT = 'kg';
export const DISPLAY_DECIMAL_PLACES = 2;
export const DELTA_PERCENT_DECIMAL_PLACES = 2;
export const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
export const MIN_SUPPORTED_YEAR = 100;
export const MAX_EXERCISE_CODE_LENGTH = 50;
export const MAX_DELETION_REASON_LENGTH = 500;
export const ERROR_CODE_UNSUPPORTED_UNIT = 'UNSUPPORTED_UNIT';
export const ERROR_CODE_INVALID_DATE_RANGE = 'INVALID_DATE_RANGE';
export const ERROR_CODE_WORKOUT_SESSION_NOT_FOUND = 'WORKOUT_SESSION_NOT_FOUND';
export const EMPTY_PERSONAL_RECORDS_MESSAGE =
  'No personal records found for the specified filters.';
export const EMPTY_PERSONAL_RECORD_HISTORY_MESSAGE =
  'No personal record history found for the specified filters.';
export const EMPTY_PERIOD_COMPARISON_MESSAGE =
  'No active workout sessions found for one or both comparison periods.';
export const PR_INVALIDATION_REASON_SESSION_DELETED =
  'SOURCE_SESSION_SOFT_DELETED';
export const PR_STATUS_RECOMPUTED = 'RECOMPUTED';
export const PR_STATUS_INVALIDATED = 'INVALIDATED';
