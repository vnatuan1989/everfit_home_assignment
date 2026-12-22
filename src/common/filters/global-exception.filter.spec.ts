import {
  ArgumentsHost,
  BadRequestException,
  HttpStatus,
  InternalServerErrorException,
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
});
