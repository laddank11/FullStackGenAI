/**
 * rag.test.js — Integration tests for the RAG pipeline.
 *
 * CONCEPT: Integration tests verify the full pipeline works end-to-end.
 * These tests require REAL services running (ChromaDB + OpenAI API key).
 *
 * Unlike unit tests that test functions in isolation, integration tests
 * make real API calls and verify that the pieces fit together correctly.
 *
 * Run these manually when services are up:
 *   npm test tests/rag.test.js
 *
 * IMPORTANT: These tests will use your OpenAI API credits.
 * Set OPENAI_API_KEY in your .env before running.
 */

import 'dotenv/config';
import { chunkText, embedText, cosineSimilarity } from '../src/services/embeddingService.js';

// Skip API tests if no key is set or the key is not a valid sk- token
const key  = (process.env.OPENAI_API_KEY || '').replace(/\s/g, '');
const SKIP = !key || !key.startsWith('sk-');
const maybeDescribe = SKIP ? describe.skip : describe;

maybeDescribe('Embedding service (requires OpenAI API key)', () => {
  test('embedText returns a 1536-dimension vector', async () => {
    const embedding = await embedText('Hello, world!');
    expect(Array.isArray(embedding)).toBe(true);
    expect(embedding).toHaveLength(1536); // text-embedding-3-small dimension
    expect(typeof embedding[0]).toBe('number');
  }, 15000); // 15s timeout for API call

  test('semantically similar sentences produce similar embeddings', async () => {
    const [embA, embB, embC] = await Promise.all([
      embedText('What is the revenue for Q3?'),
      embedText('How much did we earn in the third quarter?'), // similar
      embedText('What is the boiling point of water?'),        // unrelated
    ]);

    const simAB = cosineSimilarity(embA, embB);  // should be HIGH
    const simAC = cosineSimilarity(embA, embC);  // should be LOW

    expect(simAB).toBeGreaterThan(0.70); // similar questions → high similarity
    expect(simAC).toBeLessThan(simAB);   // unrelated question → lower similarity
    console.log(`Similar questions: ${simAB.toFixed(3)}`);
    console.log(`Unrelated question: ${simAC.toFixed(3)}`);
  }, 20000);
});

describe('Prompt building (no API needed)', () => {
  // These tests verify the RAG message construction logic
  // without making any API calls

  test('buildChatMessages includes system prompt and question', async () => {
    const { buildChatMessages } = await import('../src/services/ragService.js');
    const messages = buildChatMessages([], 'What time is it?');

    expect(messages[0].role).toBe('system');
    expect(messages[0].content.length).toBeGreaterThan(0);

    const lastMsg = messages[messages.length - 1];
    expect(lastMsg.role).toBe('user');
    expect(lastMsg.content).toBe('What time is it?');
  });

  test('buildRagMessages injects context into system prompt', async () => {
    const { buildRagMessages } = await import('../src/services/ragService.js');

    const chunks = [
      {
        text:       'Q3 revenue was $4.2M, up 12% YoY.',
        metadata:   { source: 'report.pdf' },
        similarity: 0.92,
      },
    ];

    const messages = buildRagMessages([], 'What was Q3 revenue?', chunks);

    // The system prompt should contain the context text
    expect(messages[0].content).toContain('Q3 revenue was $4.2M');
    expect(messages[0].content).toContain('report.pdf');
  });

  test('conversation history is included in messages', async () => {
    const { buildChatMessages } = await import('../src/services/ragService.js');

    const history = [
      { role: 'user',      content: 'Who are you?' },
      { role: 'assistant', content: 'I am an AI assistant.' },
    ];

    const messages = buildChatMessages(history, 'What can you do?');

    // Should have: system + 2 history + 1 current question = 4
    expect(messages).toHaveLength(4);
    expect(messages[1]).toEqual({ role: 'user', content: 'Who are you?' });
  });
});

describe('Semantic cache (no API needed)', () => {
  test('returns null for an empty cache', async () => {
    const { getCached, clearCache } = await import('../src/services/cacheService.js');
    clearCache();
    const result = getCached([0.1, 0.2, 0.3]);
    expect(result).toBeNull();
  });

  test('returns a hit for an identical embedding', async () => {
    const { getCached, setCached, clearCache } = await import('../src/services/cacheService.js');
    clearCache();

    const embedding = new Array(1536).fill(0.1); // fake embedding
    setCached(embedding, 'test question', 'test response');

    const hit = getCached(embedding);
    expect(hit).not.toBeNull();
    expect(hit.response).toBe('test response');
  });

  test('returns null when similarity is below threshold', async () => {
    const { getCached, setCached, clearCache } = await import('../src/services/cacheService.js');
    clearCache();

    const embA = new Array(1536).fill(0.1);               // [0.1, 0.1, ...]
    const embB = embA.map((v, i) => (i % 2 === 0 ? 1 : -1)); // very different

    setCached(embA, 'question A', 'response A');

    const result = getCached(embB);
    expect(result).toBeNull();
  });
});
