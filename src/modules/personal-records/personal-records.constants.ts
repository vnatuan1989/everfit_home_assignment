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
export const API_UNIT_KG_REPS = 'kg_reps';
export const API_UNIT_REPS = 'reps';
