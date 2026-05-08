/**
 * documents.js — POST /api/documents  &  GET /api/documents/status
 *
 * Handles file upload and triggers the ingestion pipeline:
 * file → extract text → chunk → embed → store in ChromaDB
 *
 * CONCEPT: Async ingestion
 * ─────────────────────────
 * Ingestion (especially embedding many chunks) can take several seconds.
 * We run it asynchronously — the HTTP request returns immediately with a
 * job ID, and the client polls for status. This keeps the API responsive.
 *
 * For this learning project we use a simple in-memory job store.
 * In production you'd use a proper job queue (Bull, BullMQ, SQS).
 */

import { Router } from 'express';
import multer from 'multer';
import { documentLimiter } from '../middleware/rateLimiter.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { logger } from '../middleware/logger.js';
import { ingestDocument } from '../services/ragService.js';
import { getChunkCount } from '../services/vectorStore.js';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

// ── Multer: in-memory file storage ───────────────────────────────────────────
// Files are held in memory as Buffers (no disk I/O needed for this project).
// SECURITY: Limit file size (10MB) and allowed MIME types to prevent abuse.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'text/plain'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF and plain text files are supported.'));
    }
  },
});

// In-memory job store: { jobId → { status, result, error } }
const jobs = new Map();

// ── POST /api/documents ───────────────────────────────────────────────────────
router.post(
  '/',
  documentLimiter,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded. Use field name "file".' });
    }

    const { originalname, buffer, mimetype } = req.file;
    const jobId = uuidv4();

    // Respond immediately with the job ID
    res.status(202).json({
      jobId,
      message: `Ingestion started for "${originalname}"`,
      statusUrl: `/api/documents/status/${jobId}`,
    });

    // Run ingestion asynchronously AFTER responding
    jobs.set(jobId, { status: 'processing', filename: originalname });

    ingestDocument(buffer, originalname, mimetype)
      .then((result) => {
        jobs.set(jobId, {
          status: result.skipped ? 'skipped' : 'complete',
          filename: originalname,
          chunksCreated: result.chunksCreated,
          skipped: result.skipped,
          completedAt: new Date().toISOString(),
        });
        logger.info(`Ingestion complete: ${originalname} (${result.chunksCreated} chunks)`);
      })
      .catch((err) => {
        jobs.set(jobId, {
          status: 'error',
          filename: originalname,
          error: err.message,
        });
        logger.error(`Ingestion failed for ${originalname}: ${err.message}`);
      });
  })
);

// ── GET /api/documents/status/:jobId ─────────────────────────────────────────
router.get('/status/:jobId', asyncHandler(async (req, res) => {
  const job = jobs.get(req.params.jobId);

  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  res.json(job);
}));

// ── GET /api/documents/stats ──────────────────────────────────────────────────
router.get('/stats', asyncHandler(async (_req, res) => {
  const totalChunks = await getChunkCount();
  res.json({ totalChunks });
}));

export default router;
