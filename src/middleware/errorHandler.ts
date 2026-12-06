import type { NextFunction, Request, Response } from 'express';
import { AppError, httpStatusOf, toEnvelope } from '../errors.js';
import type { Logger } from '../logger.js';

const HTTP_STATUS = { badRequest: 400, payloadTooLarge: 413, internalError: 500 } as const;

/** 404 for unknown API routes. */
export function notFound(req: Request, res: Response): void {
  const err = new AppError('NOT_FOUND');
  res.status(err.status).json(toEnvelope(err, req.requestId));
}

/** Maps body-parser and unknown errors to the envelope; never leaks stack traces. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) {
    return err;
  }
  const status = httpStatusOf(err);
  const type = typeof err === 'object' && err !== null ? (err as { type?: unknown }).type : undefined;
  if (type === 'entity.too.large' || status === HTTP_STATUS.payloadTooLarge) {
    return new AppError('PAYLOAD_TOO_LARGE');
  }
  if (type === 'entity.parse.failed' || status === HTTP_STATUS.badRequest) {
    return new AppError('VALIDATION_ERROR', 'The request body is not valid JSON.');
  }
  return new AppError('INTERNAL');
}

/** Express error middleware: logs server errors and replies with the error envelope. */
export function errorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const appErr = toAppError(err);
    if (appErr.status >= HTTP_STATUS.internalError) {
      logger.error('request failed', {
        requestId: req.requestId,
        code: appErr.code,
        error: err instanceof Error ? err.message : 'unknown',
        ...(appErr.code === 'INTERNAL' && err instanceof Error ? { stack: err.stack } : {}),
      });
    }
    res.status(appErr.status).json(toEnvelope(appErr, req.requestId));
  };
}
