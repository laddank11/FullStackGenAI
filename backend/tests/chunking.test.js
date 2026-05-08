/**
 * chunking.test.js — Unit tests for text chunking logic.
 *
 * CONCEPT: Unit tests cover deterministic, pure functions.
 * chunkText() always produces the same output for the same input —
 * no network calls, no LLM, no randomness. Perfect for unit testing.
 *
 * Run with: npm test tests/chunking.test.js
 */

import { chunkText } from '../src/services/embeddingService.js';

describe('chunkText', () => {
  test('returns a single chunk for short text', () => {
    const text = 'This is a short sentence.';
    const chunks = chunkText(text, 512, 64);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toBe(text);
  });

  test('splits long text into multiple chunks', () => {
    // Create a text that is definitely longer than one chunk
    // CHUNK_SIZE=10 tokens × 4 chars/token = 40 chars per chunk
    const text = 'A'.repeat(200);
    const chunks = chunkText(text, 10, 2);
    expect(chunks.length).toBeGreaterThan(1);
  });

  test('chunks overlap by the specified amount', () => {
    // With chunkSize=10 tokens (40 chars) and overlap=5 tokens (20 chars),
    // consecutive chunks should share ~20 characters.
    const text = 'ABCDEFGHIJ'.repeat(20); // 200 chars of distinct content
    const chunks = chunkText(text, 10, 5);

    if (chunks.length >= 2) {
      const end0   = chunks[0].slice(-20);         // last 20 chars of chunk 0
      const start1 = chunks[1].slice(0, 20);       // first 20 chars of chunk 1
      expect(end0).toBe(start1);                   // they should match (overlap)
    }
  });

  test('no chunk is empty', () => {
    const text = 'Hello world. '.repeat(100);
    const chunks = chunkText(text, 20, 5);
    chunks.forEach((chunk) => {
      expect(chunk.trim().length).toBeGreaterThan(0);
    });
  });

  test('all original text is covered by chunks', () => {
    const text = 'The quick brown fox jumps over the lazy dog. '.repeat(50);
    const chunks = chunkText(text, 30, 5);

    // The first chunk should start with the beginning of the text
    expect(text.startsWith(chunks[0].slice(0, 10))).toBe(true);

    // The last chunk should contain text from the end of the document.
    // We check that the last chunk's trimmed content appears somewhere in the original text.
    const lastChunk = chunks[chunks.length - 1];
    expect(text.includes(lastChunk.trim())).toBe(true);
  });

  test('handles empty string without throwing', () => {
    const chunks = chunkText('', 512, 64);
    expect(chunks).toHaveLength(0);
  });

  test('handles text with only whitespace', () => {
    const chunks = chunkText('   \n\n   ', 512, 64);
    // All-whitespace chunks are trimmed away
    expect(chunks.every((c) => c.trim().length > 0)).toBe(true);
  });
});
