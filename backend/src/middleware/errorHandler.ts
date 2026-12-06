import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

/**
 * 404 Not Found Middleware
 */
export function notFoundHandler(req: Request, res: Response, _next: NextFunction): void {
  res.status(404).json({
    success: false,
    message: `Resource not found: ${req.method} ${req.originalUrl}`,
  });
}

/**
 * Centralized Error Handling Middleware
 */
export function errorHandler(
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  // 1. Zod Validation Errors
  if (err instanceof ZodError) {
    const formattedErrors = (err.issues || []).map((e: any) => ({
      field: Array.isArray(e.path) ? e.path.join('.') : String(e.path || ''),
      message: e.message,
    }));
    res.status(400).json({
      success: false,
      message: 'Validation failed.',
      errors: formattedErrors,
    });
    return;
  }

  // 2. Syntax Errors (e.g. malformed JSON in request body)
  if (err instanceof SyntaxError && 'status' in err && (err as any).status === 400) {
    res.status(400).json({
      success: false,
      message: 'Malformed JSON payload in request body.',
    });
    return;
  }

  // 3. Mongoose Duplicate Key Error
  if (err.code === 11000) {
    const keys = Object.keys(err.keyPattern || {});
    const field = keys[0] || 'field';
    res.status(400).json({
      success: false,
      message: `A record with this ${field} already exists.`,
    });
    return;
  }

  // 4. Default / Internal Server Error
  const statusCode = err.status || err.statusCode || 500;
  const message = err.message || 'Internal Server Error';

  console.error(`[Unhandled Error] ${req.method} ${req.originalUrl}:`, err);

  res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack }),
  });
}
