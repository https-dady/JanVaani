import { ZodError } from 'zod';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    code: 'ROUTE_NOT_FOUND',
    message: `Endpoint not found: ${req.method} ${req.originalUrl}`
  });
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Input validation failed',
      details: err.errors.map((e) => ({ path: e.path.join('.'), message: e.message }))
    });
  }

  if (err?.name === 'MulterError') {
    return res.status(400).json({
      success: false,
      code: 'UPLOAD_ERROR',
      message: err.message
    });
  }

  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern || {});
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_KEY',
      message: `Duplicate value for ${fields.join(', ') || 'unique field'}`
    });
  }

  if (err?.name === 'CastError') {
    return res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: `Invalid identifier for ${err.path}`
    });
  }

  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err?.status === 400)) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_JSON',
      message: 'Malformed JSON request payload'
    });
  }

  const statusCode = err?.statusCode || err?.status || 500;
  const code = err?.code || 'INTERNAL_ERROR';

  if (statusCode >= 500) {
    logger.error('Unhandled server error', {
      method: req.method,
      path: req.originalUrl,
      error: err?.message,
      stack: err?.stack
    });
  }

  return res.status(statusCode).json({
    success: false,
    code,
    message: err?.isOperational ? err.message : statusCode < 500 ? err.message : 'An unexpected server error occurred',
    ...(err?.details ? { details: err.details } : {}),
    ...(env.nodeEnv === 'development' && !err?.isOperational ? { debug: err?.message } : {})
  });
}
