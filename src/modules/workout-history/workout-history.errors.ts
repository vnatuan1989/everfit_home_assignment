import { BadRequestException } from '@nestjs/common';
import {
  ERROR_CODE_INVALID_CURSOR,
  ERROR_CODE_INVALID_DATE_RANGE,
  ERROR_CODE_UNSUPPORTED_UNIT,
} from './workout-history.constants';

export function throwUnsupportedUnit(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code: ERROR_CODE_UNSUPPORTED_UNIT,
  });
}

export function throwInvalidCursor(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code: ERROR_CODE_INVALID_CURSOR,
  });
}

export function throwInvalidDateRange(): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message: 'fromDate must be less than or equal to toDate',
    code: ERROR_CODE_INVALID_DATE_RANGE,
  });
}

export function throwInvalidHistoryDate(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
  });
}
