import type { NextFunction, Request, Response } from 'express';

/** Incoming ids are reused only when they are short and contain no markup or separators. */
const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Reuses a well-formed incoming request id, otherwise creates a new UUID. */
export function resolveRequestId(incoming: string | null | undefined): string {
  return incoming !== undefined && incoming !== null && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
}

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string;
  }
}

/**
 * Assigns every request an id (reusing a well-formed incoming `X-Request-Id`)
 * and echoes it in the response so users can quote it when reporting issues.
 */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  req.requestId = resolveRequestId(req.get('x-request-id'));
  res.setHeader('X-Request-Id', req.requestId);
  next();
}
