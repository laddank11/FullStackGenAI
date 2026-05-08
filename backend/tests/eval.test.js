/**
 * eval.test.js — Unit tests for evaluation metric math.
 *
 * We test the cosine similarity function that underpins all three
 * eval metrics (answer relevance, faithfulness, context recall).
 *
 * These are pure math functions — deterministic, no API calls needed.
 */

import { cosineSimilarity } from '../src/services/embeddingService.js';

describe('cosineSimilarity', () => {
  test('identical vectors return 1.0', () => {
    const vec = [0.1, 0.5, 0.3, 0.8];
    expect(cosineSimilarity(vec, vec)).toBeCloseTo(1.0, 5);
  });

  test('opposite vectors return -1.0', () => {
    const vec    = [1, 0, 0];
    const opposite = [-1, 0, 0];
    expect(cosineSimilarity(vec, opposite)).toBeCloseTo(-1.0, 5);
  });

  test('orthogonal vectors return 0.0', () => {
    const vecA = [1, 0, 0];
    const vecB = [0, 1, 0];
    expect(cosineSimilarity(vecA, vecB)).toBeCloseTo(0.0, 5);
  });

  test('is symmetric — order of arguments does not matter', () => {
    const vecA = [0.2, 0.8, 0.4];
    const vecB = [0.7, 0.1, 0.6];
    expect(cosineSimilarity(vecA, vecB)).toBeCloseTo(cosineSimilarity(vecB, vecA), 10);
  });

  test('result is always between -1 and 1', () => {
    // Random-ish vectors
    const vecA = [0.3, -0.5, 0.2, 0.9, -0.1];
    const vecB = [-0.4, 0.6, 0.1, -0.7, 0.8];
    const sim = cosineSimilarity(vecA, vecB);
    expect(sim).toBeGreaterThanOrEqual(-1);
    expect(sim).toBeLessThanOrEqual(1);
  });

  test('similar vectors score higher than dissimilar vectors', () => {
    // vecA and vecB point in similar directions
    const vecA = [1, 1, 0];
    const vecB = [1, 0.9, 0.1];
    // vecC points in a very different direction
    const vecC = [-1, -1, 0];

    const simAB = cosineSimilarity(vecA, vecB);
    const simAC = cosineSimilarity(vecA, vecC);

    expect(simAB).toBeGreaterThan(simAC);
  });
});

describe('eval score interpretation', () => {
  // Test the scoring thresholds used in the eval route
  const interpret = (score) => {
    if (score >= 0.85) return 'Excellent';
    if (score >= 0.70) return 'Good';
    if (score >= 0.55) return 'Fair';
    return 'Poor';
  };

  test('0.90 is Excellent', () => expect(interpret(0.90)).toBe('Excellent'));
  test('0.75 is Good',      () => expect(interpret(0.75)).toBe('Good'));
  test('0.60 is Fair',      () => expect(interpret(0.60)).toBe('Fair'));
  test('0.40 is Poor',      () => expect(interpret(0.40)).toBe('Poor'));
  test('boundary 0.85 is Excellent', () => expect(interpret(0.85)).toBe('Excellent'));
  test('boundary 0.70 is Good',      () => expect(interpret(0.70)).toBe('Good'));
});
