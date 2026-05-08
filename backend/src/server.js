/**
 * server.js — Express application entry point.
 *
 * Startup sequence:
 *  1. Load environment variables
 *  2. Create Express app and mount all middleware
 *  3. Mount routes
 *  4. Connect to ChromaDB (vector store)
 *  5. Start listening
 *
 * Middleware order matters in Express:
 *  cors → json parsing → logging → routes → error handler
 *  (error handler must be LAST — it catches errors from all routes above it)
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { correlationId, httpLogger, logger } from './middleware/logger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { generalLimiter } from './middleware/rateLimiter.js';
import { initVectorStore } from './services/vectorStore.js';

import chatRouter      from './routes/chat.js';
import documentsRouter from './routes/documents.js';
import evalRouter      from './routes/eval.js';

const app  = express();
const PORT = process.env.PORT || 4000;

// ── Middleware ────────────────────────────────────────────────────────────────

// CORS — allow requests from the React dev server
app.use(cors({
  origin:      process.env.CORS_ORIGIN || 'http://localhost:5173',
  credentials: true,
}));

// Attach a unique correlationId to every request (for distributed tracing)
app.use(correlationId);

// HTTP access logging (Morgan)
app.use(httpLogger);

// Parse JSON request bodies (needed for POST /api/chat)
app.use(express.json({ limit: '1mb' }));

// Global rate limiter for all routes (more specific limiters applied per-route)
app.use(generalLimiter);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/chat',      chatRouter);
app.use('/api/documents', documentsRouter);
app.use('/api/eval',      evalRouter);

// Health check — used by Docker and load balancers to verify the service is up
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── Error handler (must be LAST middleware) ───────────────────────────────────
app.use(errorHandler);

// ── Startup ───────────────────────────────────────────────────────────────────
async function start() {
  try {
    // Connect to ChromaDB before accepting traffic
    await initVectorStore();

    app.listen(PORT, () => {
      logger.info(`Server running on http://localhost:${PORT}`);
      logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
      logger.info(`ChromaDB: ${process.env.CHROMA_URL || 'http://localhost:8000'}`);
    });
  } catch (err) {
    logger.error('Failed to start server', { error: err.message });
    process.exit(1);
  }
}

start();
