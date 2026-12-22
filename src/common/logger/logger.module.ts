import { Module } from '@nestjs/common';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';
import { NodeEnv } from '../../config/env.validation';
import {
  REQUEST_ID_HEADER,
  RequestWithId,
  resolveRequestId,
} from '../interceptors/request-id.interceptor';

@Module({
  imports: [
    PinoLoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (appConfigService: AppConfigService) => ({
        pinoHttp: {
          level: appConfigService.logLevel,
          genReqId: (request, response) => {
            const incomingRequest = request as RequestWithId;
            const requestId = resolveRequestId(
              incomingRequest.id ?? incomingRequest.headers[REQUEST_ID_HEADER],
            );
            incomingRequest.id = requestId;
            response.setHeader('X-Request-Id', requestId);
            return requestId;
          },
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
            ],
            censor: '[Redacted]',
          },
          transport:
            appConfigService.nodeEnv === NodeEnv.DEVELOPMENT
              ? {
                  target: 'pino-pretty',
                  options: { singleLine: true },
                }
              : undefined,
        },
      }),
    }),
  ],
  exports: [PinoLoggerModule],
})
export class LoggerModule {}
