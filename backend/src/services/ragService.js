/**
 * ragService.js — RAG pipeline orchestration.
 *
 * CONCEPT: RAG = Retrieval-Augmented Generation
 * ─────────────────────────────────────────────
 * Instead of asking the LLM to recall facts from training data
 * (which may be outdated or wrong), we:
 *   1. Retrieve relevant text from YOUR documents
 *   2. Inject that text into the prompt as "context"
 *   3. Instruct the LLM to answer ONLY from that context
 *
 * This project handles two pipelines:
 *
 * INGESTION PIPELINE (called when user uploads a document):
 *   Raw file → extract text → chunk → embed → store in ChromaDB
 *
 * RETRIEVAL PIPELINE (called on every chat message):
 *   User question → embed → similarity search → retrieve top-K chunks
 *   → inject into prompt → stream LLM response
 */

import { createHash } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';

import { embedText, embedBatch, chunkText } from './embeddingService.js';
import { addDocuments, queryDocuments, documentExists } from './vectorStore.js';
import { getCached, setCached } from './cacheService.js';
import { getSystemPrompt, buildContext } from '../prompts/manager.js';
import { logger } from '../middleware/logger.js';

const TOP_K      = parseInt(process.env.TOP_K       || '5');
const CHUNK_SIZE = parseInt(process.env.CHUNK_SIZE  || '512');
const OVERLAP    = parseInt(process.env.CHUNK_OVERLAP || '64');

// ── Ingestion Pipeline ────────────────────────────────────────────────────────

/**
 * Ingest a document: extract text → chunk → embed → store.
 *
 * @param {Buffer} fileBuffer  - Raw file bytes (from multer)
 * @param {string} filename    - Original filename
 * @param {string} mimeType    - 'application/pdf' or 'text/plain'
 * @returns {{ chunksCreated: number, skipped: boolean }}
 */
export async function ingestDocument(fileBuffer, filename, mimeType) {
  // Step 1: Extract text from the file
  const rawText = await extractText(fileBuffer, mimeType);

  if (!rawText.trim()) {
    throw new Error(
      mimeType === 'application/pdf'
        ? 'No text found in this PDF. It may be a scanned image — try a PDF with selectable text.'
        : 'Document appears to be empty.'
    );
  }

  // Step 2: Idempotency check — skip if this exact file was already ingested.
  // CONCEPT: Ingestion pipelines must be re-runnable without creating duplicates.
  // We hash the content (not the filename) so renaming a file doesn't re-ingest it.
  const docHash = createHash('sha256').update(rawText).digest('hex').slice(0, 16);
  const alreadyExists = await documentExists(docHash);

  if (alreadyExists) {
    logger.info(`Document already ingested, skipping: ${filename}`);
    return { chunksCreated: 0, skipped: true };
  }

  // Step 3: Chunk the text
  // CONCEPT: Chunking — we can't embed a 50-page doc as one vector.
  // Overlap ensures answers that span chunk boundaries aren't missed.
  const chunks = chunkText(rawText, CHUNK_SIZE, OVERLAP);
  logger.info(`Chunked "${filename}" into ${chunks.length} chunks`);

  // Step 4: Embed all chunks (batch call — one API request for all chunks)
  const embeddings = await embedBatch(chunks);

  // Step 5: Build storage items with metadata
  // CONCEPT: Always store source metadata — it lets you:
  //   a) Show citations in the UI ("Source: report.pdf, page 3")
  //   b) Filter searches to a specific document
  //   c) Delete a document later by its source name
  const items = chunks.map((text, i) => ({
    id:        `${docHash}_chunk_${i}`,  // stable, deterministic ID
    text,
    embedding: embeddings[i],
    metadata: {
      source:    filename,
      chunkIndex: i,
      totalChunks: chunks.length,
      docHash,
      ingestedAt: new Date().toISOString(),
    },
  }));

  // Step 6: Store in ChromaDB
  await addDocuments(items);

  return { chunksCreated: chunks.length, skipped: false };
}

/**
 * Extract plain text from a file buffer.
 * Supports PDF and plain text.
 */
async function extractText(buffer, mimeType) {
  if (mimeType === 'application/pdf') {
    const data = await pdfParse(buffer);
    return data.text;
  }
  // Plain text — just decode the buffer
  return buffer.toString('utf-8');
}

// ── Retrieval Pipeline ────────────────────────────────────────────────────────

/**
 * Retrieve the most relevant document chunks for a user question.
 *
 * @param {string} question
 * @returns {Promise<Array<{text, metadata, similarity}>>}
 */
export async function retrieveContext(question) {
  // Embed the question using the SAME model used during ingestion
  const queryEmbedding = await embedText(question);

  // Query ChromaDB for the top-K most similar chunks
  const chunks = await queryDocuments(queryEmbedding, TOP_K);

  logger.info(`Retrieved ${chunks.length} chunks (top similarity: ${chunks[0]?.similarity?.toFixed(3)})`);

  return { chunks, queryEmbedding };
}

/**
 * Build the messages array for an RAG-augmented conversation.
 * The retrieved context is injected into the system prompt.
 *
 * @param {object[]} conversationHistory  - [{role, content}, ...]
 * @param {string}   question
 * @param {object[]} chunks               - Retrieved document chunks
 * @returns {object[]}  - Messages array ready for OpenAI
 */
export function buildRagMessages(conversationHistory, question, chunks) {
  // Format chunks into a readable context block
  const context = buildContext(chunks);

  // Get the versioned RAG system prompt and fill in {{context}}
  const systemPrompt = getSystemPrompt('rag', { context });

  // Build the full messages array:
  // [system] + [conversation history] + [current question]
  return [
    { role: 'system', content: systemPrompt },
    ...conversationHistory.slice(-6), // Keep last 6 turns for context window efficiency
    { role: 'user', content: question },
  ];
}

/**
 * Build messages for a plain (non-RAG) conversation.
 *
 * @param {object[]} conversationHistory
 * @param {string}   question
 * @returns {object[]}
 */
export function buildChatMessages(conversationHistory, question) {
  const systemPrompt = getSystemPrompt('chat');

  return [
    { role: 'system', content: systemPrompt },
    ...conversationHistory.slice(-10),
    { role: 'user', content: question },
  ];
}

/**
 * Check the semantic cache before building RAG messages.
 * Returns cached response embedding info for use by the calling route.
 *
 * @param {number[]} queryEmbedding
 * @returns {{ response: string, cachedQuery: string } | null}
 */
export function checkCache(queryEmbedding) {
  return getCached(queryEmbedding);
}

/**
 * Store a completed response in the semantic cache.
 */
export function cacheResponse(queryEmbedding, question, response) {
  setCached(queryEmbedding, question, response);
}
