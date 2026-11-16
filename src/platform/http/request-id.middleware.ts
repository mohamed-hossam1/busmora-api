import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';

export interface RequestWithRequestId extends Request {
  requestId: string;
}

export function requestIdMiddleware(
  request: RequestWithRequestId,
  response: Response,
  next: NextFunction,
): void {
  request.requestId = randomUUID();
  response.setHeader(REQUEST_ID_HEADER, request.requestId);
  next();
}
