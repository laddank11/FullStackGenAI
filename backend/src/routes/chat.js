/**
 * chat.js — POST /api/chat
 *
 * This is the most educational route in the project.
 * It demonstrates:
 *  1. SSE (Server-Sent Events) — the streaming protocol
 *  2. Semantic cache check — skip the LLM if we've seen this question before
 *  3. RAG pipeline — retrieve context from ChromaDB when useRag=true
 *  4. Streaming LLM response — token by token via the circuit-breaker-wrapped service
 *  5. Post-stream bookkeeping — store in cache, save eval metadata
 *
 * REQUEST:  POST /api/chat
 * BODY:     { messages: [{role, content}], sessionId: string, useRag: boolean }
 * RESPONSE: text/event-stream  (SSE)
 *
 * SSE format (each message is one line ending in \n\n):
 *   data: {"token":"Hello"}\n\n
 *   data: {"token":" world"}\n\n
 *   data: [DONE]\n\n
 */

import { Router } from 'express';
import { chatLimiter } from '../middleware/rateLimiter.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { logger } from '../middleware/logger.js';
import { streamChat } from '../services/llmService.js';
import {
  retrieveContext,
  buildRagMessages,
  buildChatMessages,
  checkCache,
  cacheResponse,
} from '../services/ragService.js';

const router = Router();

// In-memory store for eval metadata, keyed by sessionId
// In production this would go in Redis or a database
export const evalStore = new Map();

router.post('/', chatLimiter, asyncHandler(async (req, res) => {
  const { messages = [], sessionId, useRag = false } = req.body;

  if (!messages.length) {
    return res.status(400).json({ error: 'messages array is required and must not be empty' });
  }

  // The current user question is the last message in the array
  const question = messages[messages.length - 1]?.content || '';
  const history  = messages.slice(0, -1); // everything before the last message

  // ── STEP 1: Set SSE headers ─────────────────────────────────────────────
  // These three headers are REQUIRED for SSE to work. This is the
  // "boilerplate" vs Next.js — you set these manually in Express.
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  // Send headers immediately — don't wait for the first data chunk
  res.flushHeaders();

  // Helper: write one SSE message. Format: "data: <json>\n\n"
  // The double newline is required by the SSE specification.
  const send = (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);

  const startTime = Date.now();
  let retrievedChunks = [];
  let queryEmbedding  = null;
  let cachedResponse  = false;
  let fullResponse    = '';

  try {
    // ── STEP 2: Semantic cache check ──────────────────────────────────────
    // Embed the question first, then check if we've seen something similar.
    // If yes, stream the cached response immediately (no LLM call needed).
    if (useRag) {
      const retrieved = await retrieveContext(question);
      queryEmbedding  = retrieved.queryEmbedding;
      retrievedChunks = retrieved.chunks;

      const cached = checkCache(queryEmbedding);
      if (cached) {
        cachedResponse = true;
        // Stream the cached response token-by-token so the UI behaves identically
        for (const char of cached.response) {
          send({ token: char });
        }
        fullResponse = cached.response;
        send({ done: true, cached: true });
        res.write('data: [DONE]\n\n');
        res.end();

        // Still save eval metadata even for cache hits
        saveEvalMetadata(sessionId, {
          question, fullResponse, retrievedChunks,
          cachedResponse, latencyMs: Date.now() - startTime,
        });
        return;
      }
    }

    // ── STEP 3: Build messages array for the LLM ──────────────────────────
    const llmMessages = useRag && retrievedChunks.length > 0
      ? buildRagMessages(history, question, retrievedChunks)
      : buildChatMessages(history, question);

    // ── STEP 4: Stream response from OpenAI ──────────────────────────────
    // streamChat() is an async generator — it yields one token at a time.
    // We iterate over it and push each token to the SSE stream.
    for await (const token of streamChat(llmMessages, { correlationId: req.correlationId })) {
      send({ token });
      fullResponse += token;
    }

    // ── STEP 5: Signal completion ─────────────────────────────────────────
    // The client reads this to know the stream is finished.
    send({ done: true, cached: false });
    res.write('data: [DONE]\n\n');

    // ── STEP 6: Post-stream bookkeeping ───────────────────────────────────
    // Cache the response for future similar questions
    if (useRag && queryEmbedding) {
      cacheResponse(queryEmbedding, question, fullResponse);
    }

    // Save metadata for the eval endpoint
    saveEvalMetadata(sessionId, {
      question, fullResponse, retrievedChunks,
      cachedResponse, latencyMs: Date.now() - startTime,
    });

  } catch (err) {
    logger.error('Chat stream error', { error: err.message, correlationId: req.correlationId });
    // Send an error event to the client so the UI can handle it gracefully
    send({ error: 'An error occurred while generating the response. Please try again.' });
    res.write('data: [DONE]\n\n');
  } finally {
    res.end();
  }
}));

function saveEvalMetadata(sessionId, data) {
  if (!sessionId) return;
  evalStore.set(sessionId, {
    ...data,
    savedAt: new Date().toISOString(),
  });
}

export default router;
