import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { ErrorDetailDto, ErrorResponseDto } from '../dto/error-response.dto';
import {
  REQUEST_ID_HEADER,
  RequestWithId,
  resolveRequestId,
} from '../interceptors/request-id.interceptor';

const INTERNAL_ERROR_MESSAGE = 'Internal server error';
const VALIDATION_ERROR_CODE = 'VALIDATION_ERROR';
const INTERNAL_ERROR_CODE = 'INTERNAL_SERVER_ERROR';
const SERVICE_UNAVAILABLE_CODE = 'SERVICE_UNAVAILABLE';
const APPLICATION_ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,64}$/;
const RATE_LIMIT_EXCEEDED_CODE = 'RATE_LIMIT_EXCEEDED';
const RATE_LIMIT_EXCEEDED_MESSAGE = 'Too Many Requests';
const PAYLOAD_TOO_LARGE_CODE = 'PAYLOAD_TOO_LARGE';
const PAYLOAD_TOO_LARGE_MESSAGE =
  'Request body exceeds the configured size limit';
const HTTP_STATUS_BAD_REQUEST = 400;
const HTTP_STATUS_UNAUTHORIZED = 401;
const HTTP_STATUS_FORBIDDEN = 403;
const HTTP_STATUS_NOT_FOUND = 404;
const HTTP_STATUS_CONFLICT = 409;
const HTTP_STATUS_UNPROCESSABLE_ENTITY = 422;
const HTTP_STATUS_TOO_MANY_REQUESTS = 429;
const HTTP_STATUS_PAYLOAD_TOO_LARGE = 413;
const HTTP_STATUS_INTERNAL_SERVER_ERROR = 500;
const HTTP_STATUS_SERVICE_UNAVAILABLE = 503;

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestWithId>();
    const response = http.getResponse<Response>();
    const statusCode = this.resolveStatusCode(exception);
    const requestId = resolveRequestId(
      request.id ?? request.headers[REQUEST_ID_HEADER],
    );
    const path = request.originalUrl ?? request.url ?? '';
    const timestamp = new Date().toISOString();

    request.id = requestId;
    response.setHeader('X-Request-Id', requestId);

    if (statusCode >= HTTP_STATUS_INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `Unhandled error status=${statusCode} requestId=${requestId} path=${path}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    const errorResponse = this.buildErrorResponse({
      exception,
      statusCode,
      requestId,
      timestamp,
      path,
    });

    response.status(statusCode).json(errorResponse);
  }

  private resolveStatusCode(exception: unknown): number {
    if (exception instanceof HttpException) {
      return exception.getStatus();
    }

    if (isPayloadTooLargeError(exception)) {
      return HTTP_STATUS_PAYLOAD_TOO_LARGE;
    }

    return HTTP_STATUS_INTERNAL_SERVER_ERROR;
  }

  private buildErrorResponse(params: {
    exception: unknown;
    statusCode: number;
    requestId: string;
    timestamp: string;
    path: string;
  }): ErrorResponseDto {
    const { exception, statusCode, requestId, timestamp, path } = params;

    if (statusCode === HTTP_STATUS_PAYLOAD_TOO_LARGE) {
      return {
        statusCode,
        error: 'Payload Too Large',
        code: PAYLOAD_TOO_LARGE_CODE,
        errorCode: PAYLOAD_TOO_LARGE_CODE,
        message: PAYLOAD_TOO_LARGE_MESSAGE,
        details: [],
        requestId,
        timestamp,
        path,
      };
    }

    if (statusCode >= HTTP_STATUS_INTERNAL_SERVER_ERROR) {
      const errorCode =
        statusCode === HTTP_STATUS_SERVICE_UNAVAILABLE
          ? SERVICE_UNAVAILABLE_CODE
          : INTERNAL_ERROR_CODE;

      return {
        statusCode,
        error: this.resolveHttpErrorName(statusCode),
        code: errorCode,
        errorCode,
        message: INTERNAL_ERROR_MESSAGE,
        details: [],
        requestId,
        timestamp,
        path,
      };
    }

    const parsed = this.parseClientException(exception, statusCode);
    return {
      statusCode,
      error: parsed.error,
      code: parsed.code,
      errorCode: parsed.code,
      message:
        statusCode === HTTP_STATUS_TOO_MANY_REQUESTS
          ? RATE_LIMIT_EXCEEDED_MESSAGE
          : parsed.message,
      details: parsed.details,
      requestId,
      timestamp,
      path,
    };
  }

  private parseClientException(
    exception: unknown,
    statusCode: number,
  ): {
    error: string;
    code: string;
    message: string;
    details: ErrorDetailDto[];
  } {
    const fallbackError = this.resolveHttpErrorName(statusCode);

    if (!(exception instanceof HttpException)) {
      return {
        error: fallbackError,
        code: VALIDATION_ERROR_CODE,
        message: fallbackError,
        details: [],
      };
    }

    const exceptionResponse = exception.getResponse();
    if (typeof exceptionResponse === 'string') {
      return {
        error: fallbackError,
        code: this.resolveClientErrorCode(statusCode),
        message: exceptionResponse,
        details: [],
      };
    }

    if (typeof exceptionResponse !== 'object' || exceptionResponse === null) {
      return {
        error: fallbackError,
        code: this.resolveClientErrorCode(statusCode),
        message: exception.message,
        details: [],
      };
    }

    const responseBody = exceptionResponse as Record<string, unknown>;
    const details = this.extractValidationDetails(responseBody.message);
    const message = this.extractMessage(
      responseBody.message,
      exception.message,
    );
    const error =
      typeof responseBody.error === 'string'
        ? responseBody.error
        : fallbackError;

    return {
      error,
      code: this.resolveClientErrorCode(statusCode, responseBody.code),
      message,
      details,
    };
  }

  private extractMessage(rawMessage: unknown, fallback: string): string {
    if (typeof rawMessage === 'string' && rawMessage.length > 0) {
      return rawMessage;
    }

    if (Array.isArray(rawMessage) && rawMessage.length > 0) {
      return rawMessage
        .filter((item): item is string => typeof item === 'string')
        .join('; ');
    }

    return fallback;
  }

  private extractValidationDetails(rawMessage: unknown): ErrorDetailDto[] {
    if (!Array.isArray(rawMessage)) {
      return [];
    }

    return rawMessage
      .filter((item): item is string => typeof item === 'string')
      .map((reason) => ({
        field: this.extractFieldName(reason),
        reason,
      }));
  }

  private extractFieldName(reason: string): string {
    const [fieldName] = reason.split(' ');
    return fieldName && fieldName.length > 0 ? fieldName : 'request';
  }

  private resolveClientErrorCode(
    statusCode: number,
    customCode?: unknown,
  ): string {
    if (
      typeof customCode === 'string' &&
      APPLICATION_ERROR_CODE_PATTERN.test(customCode)
    ) {
      return customCode;
    }

    if (statusCode === HTTP_STATUS_BAD_REQUEST) {
      return VALIDATION_ERROR_CODE;
    }

    if (statusCode === HTTP_STATUS_TOO_MANY_REQUESTS) {
      return RATE_LIMIT_EXCEEDED_CODE;
    }

    return this.resolveHttpErrorName(statusCode)
      .toUpperCase()
      .replace(/\s+/g, '_');
  }

  private resolveHttpErrorName(statusCode: number): string {
    switch (statusCode) {
      case HTTP_STATUS_BAD_REQUEST:
        return 'Bad Request';
      case HTTP_STATUS_UNAUTHORIZED:
        return 'Unauthorized';
      case HTTP_STATUS_FORBIDDEN:
        return 'Forbidden';
      case HTTP_STATUS_NOT_FOUND:
        return 'Not Found';
      case HTTP_STATUS_CONFLICT:
        return 'Conflict';
      case HTTP_STATUS_UNPROCESSABLE_ENTITY:
        return 'Unprocessable Entity';
      case HTTP_STATUS_TOO_MANY_REQUESTS:
        return 'Too Many Requests';
      case HTTP_STATUS_SERVICE_UNAVAILABLE:
        return 'Service Unavailable';
      case HTTP_STATUS_PAYLOAD_TOO_LARGE:
        return 'Payload Too Large';
      default:
        return statusCode >= HTTP_STATUS_INTERNAL_SERVER_ERROR
          ? 'Internal Server Error'
          : 'Error';
    }
  }
}

function isPayloadTooLargeError(exception: unknown): boolean {
  if (typeof exception !== 'object' || exception === null) {
    return false;
  }

  const candidate = exception as {
    status?: unknown;
    statusCode?: unknown;
    type?: unknown;
    name?: unknown;
  };

  return (
    candidate.status === HTTP_STATUS_PAYLOAD_TOO_LARGE ||
    candidate.statusCode === HTTP_STATUS_PAYLOAD_TOO_LARGE ||
    candidate.type === 'entity.too.large' ||
    candidate.name === 'PayloadTooLargeError'
  );
}
