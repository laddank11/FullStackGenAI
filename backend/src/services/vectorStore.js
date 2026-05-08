/**
 * vectorStore.js — ChromaDB wrapper for storing and querying embeddings.
 *
 * CONCEPT: ChromaDB is a vector database. Unlike a regular SQL database
 * where you query by exact values (WHERE id = 5), a vector database lets
 * you query by similarity ("find the 5 chunks most similar to this question").
 *
 * Core ChromaDB concepts used here:
 *  - Collection: like a table. Holds related documents (e.g. all uploaded files).
 *  - Document: the raw text chunk
 *  - Embedding: the vector representation of that chunk
 *  - Metadata: key-value pairs attached to each entry (source file, page, etc.)
 *  - ID: unique string identifier for each entry
 *
 * ChromaDB runs as a separate HTTP server (see docker-compose.yml).
 * This service talks to it over HTTP via the official JS client.
 */

import { ChromaClient } from 'chromadb';
import { logger } from '../middleware/logger.js';

const COLLECTION_NAME = process.env.CHROMA_COLLECTION || 'documents';

let client = null;
let collection = null;

/**
 * Initialise the ChromaDB client and get (or create) our collection.
 * Called once at server startup.
 */
export async function initVectorStore() {
  client = new ChromaClient({
    path: process.env.CHROMA_URL || 'http://localhost:8000',
  });

  // getOrCreateCollection: safe to call on every startup
  // If the collection already exists, it's returned as-is (data is preserved).
  collection = await client.getOrCreateCollection({
    name: COLLECTION_NAME,
    metadata: { 'hnsw:space': 'cosine' }, // use cosine distance (not L2)
  });

  logger.info(`ChromaDB ready — collection: "${COLLECTION_NAME}"`);
  return collection;
}

function getCollection() {
  if (!collection) {
    throw new Error('Vector store not initialised. Call initVectorStore() first.');
  }
  return collection;
}

/**
 * Store document chunks with their embeddings in ChromaDB.
 *
 * @param {object[]} items  Each item: { id, text, embedding, metadata }
 */
export async function addDocuments(items) {
  const col = getCollection();

  await col.add({
    ids:        items.map((i) => i.id),
    embeddings: items.map((i) => i.embedding),
    documents:  items.map((i) => i.text),
    metadatas:  items.map((i) => i.metadata),
  });

  logger.info(`Stored ${items.length} chunks in ChromaDB`);
}

/**
 * Query ChromaDB for the most similar chunks to a query embedding.
 *
 * @param {number[]} queryEmbedding  - Embedded user question
 * @param {number}   topK            - How many chunks to return
 * @param {object}   [filter]        - Optional metadata filter (e.g. { source: 'report.pdf' })
 * @returns {Array<{ text, metadata, distance }>}
 */
export async function queryDocuments(queryEmbedding, topK = 5, filter = null) {
  const col = getCollection();

  const queryParams = {
    queryEmbeddings: [queryEmbedding],
    nResults: topK,
    include: ['documents', 'metadatas', 'distances'],
  };

  // Optional: filter results by metadata (e.g. only search within one file)
  if (filter) {
    queryParams.where = filter;
  }

  const results = await col.query(queryParams);

  // ChromaDB returns arrays-of-arrays (one per query embedding).
  // We only ever send one query at a time, so take index [0].
  const docs      = results.documents[0]  || [];
  const metas     = results.metadatas[0]  || [];
  const distances = results.distances[0]  || [];

  return docs.map((text, i) => ({
    text,
    metadata: metas[i],
    // ChromaDB returns distance (lower = more similar).
    // Convert to similarity score (0–1, higher = more similar).
    similarity: 1 - distances[i],
  }));
}

/**
 * Check if a document (identified by a hash of its content) has already
 * been ingested. This prevents creating duplicate embeddings when the
 * same file is uploaded twice.
 *
 * @param {string} docHash  - MD5/SHA hash of the document content
 * @returns {Promise<boolean>}
 */
export async function documentExists(docHash) {
  const col = getCollection();

  const results = await col.get({
    where: { docHash },
    limit: 1,
  });

  return results.ids.length > 0;
}

/**
 * Delete all chunks belonging to a specific source file.
 * @param {string} source  - The filename stored in metadata.source
 */
export async function deleteDocument(source) {
  const col = getCollection();
  await col.delete({ where: { source } });
  logger.info(`Deleted all chunks for source: ${source}`);
}

/**
 * Return the total number of chunks stored across all documents.
 */
export async function getChunkCount() {
  const col = getCollection();
  return col.count();
}
