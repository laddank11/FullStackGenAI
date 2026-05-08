/**
 * rateLimiter.js — Per-IP rate limiting for API endpoints.
 *
 * CONCEPT: Rate limiting protects you from abuse and controls costs.
 * GenAI endpoints are especially important to limit because each request
 * can cost money (OpenAI API calls) and consume significant compute.
 *
 * We set different limits for different endpoints:
 *  - /api/chat: tighter (LLM calls are expensive)
 *  - /api/documents: tighter (embedding + storage)
 *  - general: looser (health checks, eval reads)
 */

import rateLimit from 'express-rate-limit';

// Shared config — when limit is hit, return a clear JSON error (not HTML)
const handler = (req, res) => {
  res.status(429).json({
    error: 'Too many requests',
    message: 'You have exceeded the rate limit. Please wait before retrying.',
    retryAfter: Math.ceil(req.rateLimit.resetTime / 1000),
  });
};

export const chatLimiter = rateLimit({
  windowMs: 60 * 1000,  // 1 minute window
  max: 20,              // 20 chat requests per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  handler,
});

export const documentLimiter = rateLimit({
  windowMs: 60 * 1000,  // 1 minute window
  max: 10,              // 10 document uploads per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  handler,
});

export const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler,
});
