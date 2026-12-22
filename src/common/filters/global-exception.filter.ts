import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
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
const HTTP_STATUS_BAD_REQUEST = 400;
const HTTP_STATUS_UNAUTHORIZED = 401;
const HTTP_STATUS_FORBIDDEN = 403;
const HTTP_STATUS_NOT_FOUND = 404;
const HTTP_STATUS_CONFLICT = 409;
const HTTP_STATUS_UNPROCESSABLE_ENTITY = 422;
const HTTP_STATUS_TOO_MANY_REQUESTS = 429;
const HTTP_STATUS_INTERNAL_SERVER_ERROR = 500;
const HTTP_STATUS_SERVICE_UNAVAILABLE = 503;

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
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

    if (statusCode >= HTTP_STATUS_INTERNAL_SERVER_ERROR) {
      return {
        statusCode,
        error: this.resolveHttpErrorName(statusCode),
        code: INTERNAL_ERROR_CODE,
        errorCode: INTERNAL_ERROR_CODE,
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
      message: parsed.message,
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
      code: this.resolveClientErrorCode(statusCode),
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

  private resolveClientErrorCode(statusCode: number): string {
    if (statusCode === HTTP_STATUS_BAD_REQUEST) {
      return VALIDATION_ERROR_CODE;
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
      default:
        return statusCode >= HTTP_STATUS_INTERNAL_SERVER_ERROR
          ? 'Internal Server Error'
          : 'Error';
    }
  }
}
