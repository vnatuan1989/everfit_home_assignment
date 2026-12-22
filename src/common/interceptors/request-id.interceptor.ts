import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Request, Response } from 'express';
import { Observable } from 'rxjs';

export const REQUEST_ID_HEADER = 'x-request-id';
export const MAX_REQUEST_ID_LENGTH = 128;
const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

export type RequestWithId = Request & { id?: string };

export function resolveRequestId(headerValue: unknown): string {
  if (typeof headerValue !== 'string') {
    return randomUUID();
  }

  const candidate = headerValue.trim();
  if (
    candidate.length === 0 ||
    candidate.length > MAX_REQUEST_ID_LENGTH ||
    !SAFE_REQUEST_ID_PATTERN.test(candidate)
  ) {
    return randomUUID();
  }

  return candidate;
}

@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithId>();
    const response = http.getResponse<Response>();
    const requestId = resolveRequestId(
      request.id ?? request.headers[REQUEST_ID_HEADER],
    );

    request.id = requestId;
    response.setHeader('X-Request-Id', requestId);

    return next.handle();
  }
}
