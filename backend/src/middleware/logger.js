/**
 * logger.js — Structured request logging with correlation IDs.
 *
 * CONCEPT: Every request gets a unique correlationId. This ID is attached
 * to every log line for that request, so you can trace a single request
 * through all the services it touched — even when many requests are
 * interleaved in the logs.
 */

import morgan from 'morgan';
import { createLogger, format, transports } from 'winston';
import { v4 as uuidv4 } from 'uuid';

// ── Winston: structured JSON logger ──────────────────────────────────────────
export const logger = createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: format.combine(
    format.timestamp(),
    format.errors({ stack: true }),
    // In dev: colorized, human-readable. In prod: JSON (for log aggregators).
    process.env.NODE_ENV === 'production'
      ? format.json()
      : format.combine(format.colorize(), format.simple())
  ),
  transports: [new transports.Console()],
});

// ── Middleware: attach correlationId to every request ────────────────────────
export function correlationId(req, res, next) {
  // Allow callers to pass their own ID (useful for distributed tracing)
  req.correlationId = req.headers['x-correlation-id'] || uuidv4();
  // Echo it back so the client can correlate its own logs
  res.setHeader('x-correlation-id', req.correlationId);
  next();
}

// ── Morgan: HTTP access log ───────────────────────────────────────────────────
// Custom token that includes the correlationId in each access log line
morgan.token('correlationId', (req) => req.correlationId);

export const httpLogger = morgan(
  ':correlationId :method :url :status :response-time ms - :res[content-length]'
);
