import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  ERROR_CODE_INVALID_DATE_RANGE,
  ERROR_CODE_UNSUPPORTED_UNIT,
  ERROR_CODE_WORKOUT_SESSION_NOT_FOUND,
} from './personal-records.constants';

export function throwUnsupportedUnit(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code: ERROR_CODE_UNSUPPORTED_UNIT,
  });
}

export function throwInvalidDateRange(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code: ERROR_CODE_INVALID_DATE_RANGE,
  });
}

export function throwInvalidPeriodDate(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
  });
}

export function throwWorkoutSessionNotFound(): never {
  throw new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: 'Workout session was not found or is already soft-deleted',
    code: ERROR_CODE_WORKOUT_SESSION_NOT_FOUND,
  });
}
