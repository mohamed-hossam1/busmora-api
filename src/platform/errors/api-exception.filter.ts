import {
  Catch,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import type { RequestWithRequestId } from '../http/request-id.middleware.js';
import { ValidationFailedException } from '../http/validation.pipe.js';
import type { ApiErrorResponse } from './api-error-response.js';
import { mapError } from './error-mapper.js';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<RequestWithRequestId>();
    const response = context.getResponse<Response>();
    const { status, code, messageKey } = mapError(exception);
    const correlationId = request.requestId;

    if (status >= 500) {
      const exceptionName =
        exception instanceof Error ? exception.name : typeof exception;
      // Keep stack frames for debugging, excluding messages and request data.
      const stack =
        exception instanceof Error && exception.stack
          ? exception.stack
              .split('\n')
              .filter((line) => line.trimStart().startsWith('at '))
              .join('\n') || undefined
          : undefined;

      this.logger.error(
        `API request failed code=${code} status=${status} method=${request.method} ` +
          `path=${request.path} correlationId=${correlationId} exception=${exceptionName}`,
        stack,
      );
    }

    if (response.headersSent) return;

    const body: ApiErrorResponse = {
      error: {
        code,
        messageKey,
        details:
          exception instanceof ValidationFailedException
            ? { fields: exception.fields }
            : {},
        correlationId,
      },
    };
    response.status(status).json(body);
  }
}
