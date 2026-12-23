import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { GlobalExceptionFilter } from './global-exception.filter';

type JsonBody = Record<string, unknown>;

function createHost(params: { url: string; requestId?: string }): {
  host: ArgumentsHost;
  status: jest.Mock;
  json: jest.MockedFunction<(body: JsonBody) => void>;
  setHeader: jest.Mock;
} {
  const json: jest.MockedFunction<(body: JsonBody) => void> = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const setHeader = jest.fn();
  const request = {
    id: params.requestId,
    originalUrl: params.url,
    url: params.url,
    headers: params.requestId ? { 'x-request-id': params.requestId } : {},
  };
  const response = { status, setHeader };

  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json, setHeader };
}

describe('GlobalExceptionFilter', () => {
  const filter = new GlobalExceptionFilter();

  it('hides internal details and stack traces for 500 errors', () => {
    const { host, status, json } = createHost({
      url: '/health',
      requestId: 'req-safe-500',
    });
    const internalError = new InternalServerErrorException(
      'PrismaClientKnownRequestError: SELECT * FROM secret_table',
    );
    internalError.stack =
      'InternalServerErrorException: PrismaClientKnownRequestError\n    at QueryEngine.secret';

    filter.catch(internalError, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const responseBody = json.mock.calls[0]?.[0] as JsonBody;
    expect(responseBody.statusCode).toBe(500);
    expect(responseBody.code).toBe('INTERNAL_SERVER_ERROR');
    expect(responseBody.errorCode).toBe('INTERNAL_SERVER_ERROR');
    expect(responseBody.message).toBe('Internal server error');
    expect(responseBody.details).toEqual([]);
    expect(responseBody.requestId).toBe('req-safe-500');
    expect(responseBody.path).toBe('/health');
    expect(JSON.stringify(responseBody)).not.toContain('Prisma');
    expect(JSON.stringify(responseBody)).not.toContain('secret_table');
    expect(JSON.stringify(responseBody)).not.toContain('stack');
    expect(JSON.stringify(responseBody)).not.toContain('QueryEngine');
  });

  it('preserves validation messages for 400 errors', () => {
    const { host, status, json } = createHost({
      url: '/api/v1/workouts',
      requestId: 'req-safe-400',
    });
    const validationError = new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      message: ['userId must be a UUID', 'exercises should not be empty'],
    });

    filter.catch(validationError, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    const responseBody = json.mock.calls[0]?.[0] as JsonBody;
    expect(responseBody.statusCode).toBe(400);
    expect(responseBody.code).toBe('VALIDATION_ERROR');
    expect(responseBody.message).toBe(
      'userId must be a UUID; exercises should not be empty',
    );
    expect(responseBody.details).toEqual([
      { field: 'userId', reason: 'userId must be a UUID' },
      { field: 'exercises', reason: 'exercises should not be empty' },
    ]);
    expect(responseBody.requestId).toBe('req-safe-400');
    expect(responseBody.path).toBe('/api/v1/workouts');
  });

  it('emits a validated custom application code for 4xx errors', () => {
    const { host, json } = createHost({
      url: '/api/v1/workouts',
      requestId: 'req-custom-code',
    });

    filter.catch(
      new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        message: 'Referenced exercise is not in the active controlled catalog',
        code: 'EXERCISE_NOT_FOUND_OR_INACTIVE',
      }),
      host,
    );

    const responseBody = json.mock.calls[0]?.[0] as JsonBody;
    expect(responseBody.code).toBe('EXERCISE_NOT_FOUND_OR_INACTIVE');
    expect(responseBody.errorCode).toBe('EXERCISE_NOT_FOUND_OR_INACTIVE');
  });

  it('rejects malformed custom codes and injection strings', () => {
    const { host, json } = createHost({
      url: '/api/v1/workouts',
      requestId: 'req-bad-code',
    });

    filter.catch(
      new HttpException(
        {
          statusCode: 400,
          message: 'bad code',
          code: 'invalid-code; DROP TABLE',
        },
        400,
      ),
      host,
    );

    const responseBody = json.mock.calls[0]?.[0] as JsonBody;
    expect(responseBody.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(responseBody)).not.toContain('DROP TABLE');
  });

  it('maps 503 to SERVICE_UNAVAILABLE and logs status 500+', () => {
    const loggerError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation();
    const { host, status, json } = createHost({
      url: '/health',
      requestId: 'req-safe-503',
    });

    filter.catch(
      new ServiceUnavailableException('database ping failed: secret'),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    const responseBody = json.mock.calls[0]?.[0] as JsonBody;
    expect(responseBody.code).toBe('SERVICE_UNAVAILABLE');
    expect(responseBody.errorCode).toBe('SERVICE_UNAVAILABLE');
    expect(responseBody.message).toBe('Internal server error');
    expect(JSON.stringify(responseBody)).not.toContain('secret');
    expect(loggerError).toHaveBeenCalled();
    const loggedMessage = String(loggerError.mock.calls[0]?.[0] ?? '');
    expect(loggedMessage).toContain('req-safe-503');
    expect(loggedMessage).toContain('/health');
    loggerError.mockRestore();
  });

  it('maps 429 throttling errors to RATE_LIMIT_EXCEEDED without leaking internals', () => {
    const { host, status, json } = createHost({
      url: '/api/v1/workouts',
      requestId: 'req-safe-429',
    });

    filter.catch(
      new HttpException('ThrottlerException: Too Many Requests', 429),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.TOO_MANY_REQUESTS);
    const responseBody = json.mock.calls[0]?.[0] as JsonBody;
    expect(responseBody.statusCode).toBe(429);
    expect(responseBody.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(responseBody.errorCode).toBe('RATE_LIMIT_EXCEEDED');
    expect(responseBody.message).toBe('Too Many Requests');
    expect(JSON.stringify(responseBody)).not.toContain('ThrottlerException');
    expect(JSON.stringify(responseBody)).not.toContain('stack');
  });

  it('maps oversized JSON bodies to 413 without leaking internals', () => {
    const { host, status, json } = createHost({
      url: '/api/v1/workouts',
      requestId: 'req-safe-413',
    });
    const payloadError = Object.assign(new Error('request entity too large'), {
      status: 413,
      statusCode: 413,
      type: 'entity.too.large',
      name: 'PayloadTooLargeError',
    });

    filter.catch(payloadError, host);

    expect(status).toHaveBeenCalledWith(413);
    const responseBody = json.mock.calls[0]?.[0] as JsonBody;
    expect(responseBody.statusCode).toBe(413);
    expect(responseBody.code).toBe('PAYLOAD_TOO_LARGE');
    expect(responseBody.message).toBe(
      'Request body exceeds the configured size limit',
    );
    expect(JSON.stringify(responseBody)).not.toContain('entity too large');
  });

  it('logs 500 errors with requestId and path without leaking them to the body', () => {
    const loggerError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation();
    const { host, json } = createHost({
      url: '/api/v1/workouts',
      requestId: 'req-log-500',
    });

    filter.catch(new InternalServerErrorException('raw db failure'), host);

    const responseBody = json.mock.calls[0]?.[0] as JsonBody;
    expect(responseBody.message).toBe('Internal server error');
    expect(JSON.stringify(responseBody)).not.toContain('raw db failure');
    expect(loggerError).toHaveBeenCalled();
    const loggedMessage = String(loggerError.mock.calls[0]?.[0] ?? '');
    expect(loggedMessage).toContain('req-log-500');
    expect(loggedMessage).toContain('/api/v1/workouts');
    loggerError.mockRestore();
  });
});
