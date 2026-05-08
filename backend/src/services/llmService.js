/**
 * llmService.js — OpenAI chat completions with circuit breaker + retry.
 *
 * CONCEPT: Circuit Breaker Pattern
 * ─────────────────────────────────
 * OpenAI's API sometimes has outages or rate-limit spikes. Without a
 * circuit breaker, every user request would hang for 30s waiting for a
 * timeout. With one, we "open the circuit" after repeated failures and
 * immediately fall back to a secondary model (or a graceful error).
 *
 * State machine:
 *
 *   CLOSED ──(5 failures in 60s)──→ OPEN ──(30s cooldown)──→ HALF_OPEN
 *      ↑                                                           │
 *      └────────────────(1 success)────────────────────────────────┘
 *      CLOSED ←──(1 failure)── OPEN ←──────────────────────────────┘
 *
 * CONCEPT: Retry with Exponential Backoff + Jitter
 * ──────────────────────────────────────────────────
 * On transient failures (network blip, 429 rate limit) we retry, but
 * with increasing delays to avoid hammering the API.
 *
 *   Attempt 1: fail → wait 1s
 *   Attempt 2: fail → wait 2s
 *   Attempt 3: fail → wait 4s
 *   (+ random jitter to avoid thundering-herd when many clients retry simultaneously)
 */

import OpenAI from 'openai';
import { logger } from '../middleware/logger.js';

const openai = new OpenAI({ apiKey: (process.env.OPENAI_API_KEY || '').trim() });

const PRIMARY_MODEL  = process.env.CHAT_MODEL    || 'gpt-4o-mini';
const FALLBACK_MODEL = process.env.FALLBACK_MODEL || 'gpt-3.5-turbo';

// ── Circuit Breaker ───────────────────────────────────────────────────────────

const FAILURE_THRESHOLD = 5;    // open circuit after 5 failures
const WINDOW_MS         = 60000; // within a 60-second window
const COOLDOWN_MS       = 30000; // stay open for 30 seconds

const breaker = {
  state: 'CLOSED',          // CLOSED | OPEN | HALF_OPEN
  failures: [],             // timestamps of recent failures
  openedAt: null,           // when did the circuit open?
};

function recordFailure() {
  const now = Date.now();
  // Keep only failures within the window
  breaker.failures = breaker.failures.filter((t) => now - t < WINDOW_MS);
  breaker.failures.push(now);

  if (breaker.failures.length >= FAILURE_THRESHOLD) {
    breaker.state    = 'OPEN';
    breaker.openedAt = now;
    logger.warn('Circuit breaker OPENED — switching to fallback model');
  }
}

function recordSuccess() {
  breaker.failures = [];
  if (breaker.state !== 'CLOSED') {
    breaker.state = 'CLOSED';
    logger.info('Circuit breaker CLOSED — primary model recovered');
  }
}

function isCircuitOpen() {
  if (breaker.state === 'CLOSED') return false;

  if (breaker.state === 'OPEN') {
    // After cooldown, allow one test request (HALF_OPEN)
    if (Date.now() - breaker.openedAt > COOLDOWN_MS) {
      breaker.state = 'HALF_OPEN';
      logger.info('Circuit breaker HALF_OPEN — testing primary model');
      return false; // let the request through
    }
    return true; // still cooling down
  }

  return false; // HALF_OPEN: let one through
}

// ── Retry with exponential backoff ───────────────────────────────────────────

async function withRetry(fn, maxAttempts = 3) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const isRetryable =
        err.status === 429 ||  // rate limit
        err.status === 503 ||  // service unavailable
        err.code === 'ECONNRESET';

      if (!isRetryable || attempt === maxAttempts) throw err;

      // Exponential backoff: 1s, 2s, 4s + random jitter (0–500ms)
      const delay = Math.pow(2, attempt - 1) * 1000 + Math.random() * 500;
      logger.warn(`Attempt ${attempt} failed (${err.message}). Retrying in ${Math.round(delay)}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

// ── Main streaming function ───────────────────────────────────────────────────

/**
 * Create a streaming chat completion.
 * Returns an async iterable of token strings.
 *
 * CONCEPT: OpenAI's streaming API returns an async iterable.
 * Each iteration gives you one "chunk" — usually 1–3 tokens.
 * We yield each token so the Express route can push it to the SSE stream.
 *
 * @param {object[]} messages  - OpenAI messages array [{role, content}, ...]
 * @param {object}   [options] - { correlationId, useFallback }
 */
export async function* streamChat(messages, options = {}) {
  const useFallback = options.useFallback || isCircuitOpen();
  const model       = useFallback ? FALLBACK_MODEL : PRIMARY_MODEL;

  if (useFallback && isCircuitOpen()) {
    logger.warn(`Circuit OPEN — using fallback model: ${FALLBACK_MODEL}`);
  }

  logger.info(`Starting stream [model=${model}]`, {
    correlationId: options.correlationId,
    messageCount:  messages.length,
  });

  let stream;

  try {
    stream = await withRetry(() =>
      openai.chat.completions.create({
        model,
        messages,
        stream: true,
        temperature: 0.7,
        max_tokens:  1500,
      })
    );
  } catch (err) {
    recordFailure();
    // If primary failed and we haven't tried fallback yet, try it once
    if (!useFallback) {
      logger.error(`Primary model failed, trying fallback: ${err.message}`);
      yield* streamChat(messages, { ...options, useFallback: true });
      return;
    }
    throw err; // both models failed — propagate to error handler
  }

  let fullResponse = '';

  for await (const chunk of stream) {
    const token = chunk.choices[0]?.delta?.content || '';
    if (token) {
      fullResponse += token;
      yield token;
    }
  }

  recordSuccess();

  logger.info(`Stream complete [tokens≈${Math.ceil(fullResponse.length / 4)}]`, {
    correlationId: options.correlationId,
  });
}

/**
 * Non-streaming completion — used for eval score generation.
 * @param {object[]} messages
 * @returns {Promise<string>}
 */
export async function completeChat(messages) {
  const response = await withRetry(() =>
    openai.chat.completions.create({
      model:       PRIMARY_MODEL,
      messages,
      stream:      false,
      temperature: 0,      // deterministic for evals
      max_tokens:  500,
    })
  );
  return response.choices[0].message.content;
}

export function getBreakerState() {
  return { ...breaker, failures: breaker.failures.length };
}
