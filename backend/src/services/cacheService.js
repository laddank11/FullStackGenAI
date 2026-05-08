/**
 * cacheService.js — Semantic cache for LLM responses.
 *
 * CONCEPT: A regular cache matches by exact string.
 *   "What is revenue?"     → cache miss  (never asked before)
 *   "What is the revenue?" → cache miss  (different string, even though same meaning!)
 *
 * A semantic cache matches by *meaning* using vector similarity:
 *   "What is revenue?"     → embed → store
 *   "What is the revenue?" → embed → similarity 0.97 → CACHE HIT ✓
 *   "Tell me about dogs"   → embed → similarity 0.31 → cache miss ✗
 *
 * This reduces LLM API calls (and costs) by 30-60% in real applications.
 *
 * Implementation: in-memory array sorted by insertion time.
 * In production you'd persist this in Redis so it survives server restarts.
 */

import { cosineSimilarity } from './embeddingService.js';
import { logger } from '../middleware/logger.js';

const MAX_ENTRIES    = parseInt(process.env.CACHE_MAX_ENTRIES || '500');
const SIM_THRESHOLD  = parseFloat(process.env.CACHE_SIMILARITY_THRESHOLD || '0.92');

// Each entry: { queryEmbedding: number[], query: string, response: string, createdAt: Date }
const cache = [];

let hits   = 0;
let misses = 0;

/**
 * Look up a query in the semantic cache.
 *
 * @param {number[]} queryEmbedding  - The embedded form of the user's question
 * @returns {{ response: string } | null}  - Cached response or null
 */
export function getCached(queryEmbedding) {
  for (const entry of cache) {
    const similarity = cosineSimilarity(queryEmbedding, entry.queryEmbedding);

    if (similarity >= SIM_THRESHOLD) {
      hits++;
      logger.info(`Semantic cache HIT (similarity: ${similarity.toFixed(3)})`);
      return { response: entry.response, cachedQuery: entry.query };
    }
  }

  misses++;
  return null;
}

/**
 * Store a new query-response pair in the cache.
 *
 * @param {number[]} queryEmbedding
 * @param {string}   query      - Original question text (for logging/debugging)
 * @param {string}   response   - The LLM's full response
 */
export function setCached(queryEmbedding, query, response) {
  // Evict oldest entry if we're at the size limit (LRU-style)
  if (cache.length >= MAX_ENTRIES) {
    cache.shift(); // remove first (oldest) entry
  }

  cache.push({ queryEmbedding, query, response, createdAt: new Date() });
  logger.info(`Cached response for query: "${query.slice(0, 60)}..."`);
}

/**
 * Return cache statistics — useful for the eval dashboard.
 */
export function getCacheStats() {
  const total = hits + misses;
  return {
    entries:  cache.length,
    hits,
    misses,
    hitRate:  total > 0 ? (hits / total).toFixed(3) : 0,
    maxEntries: MAX_ENTRIES,
    threshold:  SIM_THRESHOLD,
  };
}

/**
 * Clear the entire cache (useful for testing).
 */
export function clearCache() {
  cache.length = 0;
  hits   = 0;
  misses = 0;
}
