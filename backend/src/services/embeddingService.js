/**
 * embeddingService.js — Convert text into embedding vectors via OpenAI.
 *
 * CONCEPT: An embedding is a list of numbers (a vector) that represents
 * the *meaning* of a piece of text in high-dimensional space. Text with
 * similar meanings will have vectors that point in similar directions.
 *
 * Key rule: Always use the SAME model for both ingestion (storing docs)
 * and retrieval (querying). Mixing models produces meaningless results
 * because each model creates its own incompatible vector space.
 *
 * Model used: text-embedding-3-small
 *  - 1536 dimensions
 *  - Very cheap (~$0.00002 per 1K tokens)
 *  - Good quality for RAG use cases
 */

import OpenAI from 'openai';
import { logger } from '../middleware/logger.js';

// Trim the key in case .env has accidental trailing whitespace or newlines
const openai = new OpenAI({ apiKey: (process.env.OPENAI_API_KEY || '').trim() });

const MODEL = process.env.EMBEDDING_MODEL || 'text-embedding-3-small';

/**
 * Embed a single string. Returns a Float32Array (a list of numbers).
 * @param {string} text
 * @returns {Promise<number[]>}
 */
export async function embedText(text) {
  // Truncate if necessary — embedding models have token limits too
  const truncated = text.slice(0, 8000);

  const response = await openai.embeddings.create({
    model: MODEL,
    input: truncated,
  });

  return response.data[0].embedding;
}

/**
 * Embed multiple strings in one API call (more efficient than calling
 * embedText() in a loop — fewer round trips to the API).
 * @param {string[]} texts
 * @returns {Promise<number[][]>}
 */
export async function embedBatch(texts) {
  logger.info(`Embedding batch of ${texts.length} texts`);

  // OpenAI allows up to 2048 inputs per batch request
  const BATCH_SIZE = 100;
  const results = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE).map((t) => t.slice(0, 8000));

    const response = await openai.embeddings.create({
      model: MODEL,
      input: batch,
    });

    // OpenAI returns embeddings in the same order as input
    results.push(...response.data.map((d) => d.embedding));
  }

  return results;
}

/**
 * Cosine similarity between two vectors.
 * Returns a value from -1 (opposite) to 1 (identical).
 * Values above 0.85 are generally considered "similar" for RAG purposes.
 * @param {number[]} vecA
 * @param {number[]} vecB
 * @returns {number}
 */
export function cosineSimilarity(vecA, vecB) {
  let dot = 0;
  let magA = 0;
  let magB = 0;

  for (let i = 0; i < vecA.length; i++) {
    dot  += vecA[i] * vecB[i];
    magA += vecA[i] * vecA[i];
    magB += vecB[i] * vecB[i];
  }

  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

/**
 * Simple text chunking with overlap.
 *
 * CONCEPT: We can't embed an entire document as one vector — the embedding
 * loses specificity. We split the doc into overlapping chunks.
 * Overlap prevents an answer from being split across a chunk boundary.
 *
 * Approximation: 1 token ≈ 4 characters (works well for English)
 *
 * @param {string} text        - Full document text
 * @param {number} chunkSize   - Target chunk size in tokens
 * @param {number} overlap     - Overlap between chunks in tokens
 * @returns {string[]}         - Array of text chunks
 */
export function chunkText(text, chunkSize = 512, overlap = 64) {
  const charSize    = chunkSize * 4;   // convert tokens → characters
  const charOverlap = overlap  * 4;

  const chunks = [];
  let start = 0;

  while (start < text.length) {
    const end = Math.min(start + charSize, text.length);
    const chunk = text.slice(start, end).trim();

    if (chunk.length > 0) {
      chunks.push(chunk);
    }

    // Advance by (chunkSize - overlap) so consecutive chunks share 'overlap' chars
    start += charSize - charOverlap;

    // Safety: if overlap >= chunkSize we'd loop forever
    if (charSize <= charOverlap) break;
  }

  return chunks;
}
