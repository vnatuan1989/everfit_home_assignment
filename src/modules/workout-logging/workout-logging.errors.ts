import {
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ERROR_CODE_EXERCISE_NOT_FOUND_OR_INACTIVE,
  ERROR_CODE_IDEMPOTENCY_KEY_IN_PROGRESS,
  ERROR_CODE_IDEMPOTENCY_KEY_INVALID,
  ERROR_CODE_IDEMPOTENCY_KEY_PAYLOAD_MISMATCH,
  ERROR_CODE_INVALID_EXERCISE_WEIGHT,
  ERROR_CODE_UNSUPPORTED_UNIT,
} from './workout-logging.constants';

export function throwExerciseNotFoundOrInactive(): never {
  throw new UnprocessableEntityException({
    statusCode: 422,
    error: 'Unprocessable Entity',
    message: 'Referenced exercise is not in the active controlled catalog',
    code: ERROR_CODE_EXERCISE_NOT_FOUND_OR_INACTIVE,
  });
}

export function throwInvalidExerciseWeight(message: string): never {
  throw new UnprocessableEntityException({
    statusCode: 422,
    error: 'Unprocessable Entity',
    message,
    code: ERROR_CODE_INVALID_EXERCISE_WEIGHT,
  });
}

export function throwUnsupportedUnit(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code: ERROR_CODE_UNSUPPORTED_UNIT,
  });
}

export function throwInvalidIdempotencyKey(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code: ERROR_CODE_IDEMPOTENCY_KEY_INVALID,
  });
}

export function throwIdempotencyPayloadMismatch(): never {
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message: 'Idempotency-Key was reused with a different request payload',
    code: ERROR_CODE_IDEMPOTENCY_KEY_PAYLOAD_MISMATCH,
  });
}

export function throwIdempotencyKeyInProgress(): never {
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message: 'Idempotency-Key is already being processed',
    code: ERROR_CODE_IDEMPOTENCY_KEY_IN_PROGRESS,
  });
}
