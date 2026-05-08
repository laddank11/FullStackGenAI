/**
 * errorHandler.js — Centralised error handling middleware.
 *
 * CONCEPT: A single error handler at the end of the middleware chain
 * catches all unhandled errors. This means:
 *  1. You don't repeat try/catch in every route
 *  2. Error format is always consistent (clients can rely on the shape)
 *  3. You log errors in one place with full context
 *
 * Express identifies error-handling middleware by its 4-argument signature:
 * (err, req, res, next) — note the leading `err` parameter.
 */

import { logger } from './logger.js';

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  // Log the full error with context for debugging
  logger.error('Unhandled error', {
    correlationId: req.correlationId,
    method: req.method,
    url: req.url,
    error: err.message,
    stack: err.stack,
  });

  // Map known error types to appropriate HTTP status codes
  const status = err.status || err.statusCode || 500;

  // OpenAI API errors have a specific shape
  if (err.constructor?.name === 'APIError') {
    return res.status(502).json({
      error: 'AI service error',
      message: 'The AI service returned an error. Please try again.',
      correlationId: req.correlationId,
    });
  }

  // Don't leak stack traces or internal details in production
  const message =
    process.env.NODE_ENV === 'production'
      ? 'An unexpected error occurred'
      : err.message;

  res.status(status).json({
    error: 'Internal server error',
    message,
    correlationId: req.correlationId,
  });
}

// Wrap async route handlers so they forward errors to errorHandler
// Usage: router.post('/path', asyncHandler(async (req, res) => { ... }))
export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
