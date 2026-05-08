/**
 * eval.js — GET /api/eval/:sessionId
 *
 * CONCEPT: LLM Evaluation Metrics
 * ─────────────────────────────────
 * You can't unit test an LLM output with assertEqual().
 * Instead we measure quality along three dimensions:
 *
 *  1. ANSWER RELEVANCE — Did the LLM actually answer the question?
 *     Method: embed both the question and the answer, measure cosine similarity.
 *     High score = the answer is semantically close to the question topic.
 *     Low score = the LLM went off-topic.
 *
 *  2. FAITHFULNESS — Did the LLM stick to the retrieved context?
 *     Method: embed both the answer and the context chunks together,
 *     measure cosine similarity.
 *     High score = answer is grounded in the context (good).
 *     Low score = the LLM may have hallucinated facts not in the context.
 *
 *  3. CONTEXT RECALL — Did we retrieve the right chunks?
 *     Method: measure how many retrieved chunks are actually relevant
 *     to the question (similarity above a threshold).
 *
 * Note: These are approximations of the full Ragas metrics, implemented
 * without requiring a separate evaluation LLM call to keep things simple.
 * Production systems use frameworks like Ragas, LangSmith, or DeepEval.
 */

import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler.js';
import { logger } from '../middleware/logger.js';
import { embedText, cosineSimilarity } from '../services/embeddingService.js';
import { completeChat } from '../services/llmService.js';
import { getCacheStats } from '../services/cacheService.js';
import { getBreakerState } from '../services/llmService.js';
import { evalStore } from './chat.js';

const router = Router();

// ── GET /api/eval/:sessionId ──────────────────────────────────────────────────
router.get('/:sessionId', asyncHandler(async (req, res) => {
  const data = evalStore.get(req.params.sessionId);

  if (!data) {
    return res.status(404).json({ error: 'No eval data found for this session' });
  }

  const { question, fullResponse, retrievedChunks, cachedResponse, latencyMs } = data;

  // Compute metrics asynchronously
  const metrics = await computeMetrics(question, fullResponse, retrievedChunks);

  res.json({
    sessionId:      req.params.sessionId,
    question:       question.slice(0, 200),
    cachedResponse,
    latencyMs,
    chunksRetrieved: retrievedChunks.length,
    metrics,
    retrievedSources: retrievedChunks.map((c) => ({
      source:     c.metadata?.source,
      similarity: c.similarity?.toFixed(3),
      preview:    c.text?.slice(0, 100) + '...',
    })),
  });
}));

// ── GET /api/eval/system/health ───────────────────────────────────────────────
router.get('/system/health', asyncHandler(async (_req, res) => {
  res.json({
    cache:          getCacheStats(),
    circuitBreaker: getBreakerState(),
    evalSessions:   evalStore.size,
  });
}));

// ── Metric computation ────────────────────────────────────────────────────────

async function computeMetrics(question, answer, chunks) {
  // ── Answer Relevance (embedding-based) ───────────────────────────────────
  // We generate a NEW question from the answer, then measure how similar
  // that generated question is to the original. If the answer truly addresses
  // the question, a question derived from the answer should be close to the
  // original question in embedding space.
  // This is the Ragas "answer relevance" approach and avoids the
  // question-vs-statement structural mismatch problem.
  let answerRelevance = 0;
  try {
    const generatedQuestion = await completeChat([
      { role: 'system', content: 'Generate a concise question that this answer is responding to. Return ONLY the question, nothing else.' },
      { role: 'user',   content: `Answer: ${answer}` },
    ]);

    logger.info(`Eval — generated question: "${generatedQuestion?.slice(0, 80)}"`);

    const [origEmb, genEmb] = await Promise.all([
      embedText(question),
      embedText(generatedQuestion),
    ]);
    answerRelevance = cosineSimilarity(origEmb, genEmb);
    logger.info(`Eval — answer relevance (LLM method): ${answerRelevance.toFixed(3)}`);
  } catch (err) {
    logger.warn(`Eval — answer relevance LLM call failed, using embedding fallback: ${err.message}`);
    const [qEmb, aEmb] = await Promise.all([embedText(question), embedText(answer)]);
    answerRelevance = cosineSimilarity(qEmb, aEmb);
  }

  // ── Faithfulness (LLM-as-judge) ───────────────────────────────────────────
  // Break the answer into claims, then ask the LLM whether each claim
  // is supported by the retrieved context. Score = supported / total claims.
  // This is far more accurate than embedding similarity.
  let faithfulness  = null;
  let contextRecall = null;

  if (chunks.length > 0) {
    const contextText = chunks.map((c) => c.text).join('\n\n');

    try {
      const judgement = await completeChat([
        {
          role: 'system',
          content: `You are an evaluation assistant. Given a context and an answer,
rate how well the answer is supported by the context.
Respond with ONLY a JSON object in this exact format:
{"score": <number 0.0-1.0>, "reason": "<one sentence>"}
Where 1.0 means every claim in the answer is fully supported by the context,
and 0.0 means the answer contains claims not found in the context at all.`,
        },
        {
          role: 'user',
          content: `Context:\n${contextText}\n\nAnswer:\n${answer}`,
        },
      ]);

      // Parse the JSON response from the LLM judge
      const parsed = JSON.parse(judgement.match(/\{.*\}/s)?.[0] || '{}');
      faithfulness = typeof parsed.score === 'number' ? parsed.score : null;
    } catch {
      // Fallback to embedding similarity if LLM judge fails
      const [aEmb, cEmb] = await Promise.all([embedText(answer), embedText(contextText)]);
      faithfulness = cosineSimilarity(aEmb, cEmb);
    }

    // Context Recall: fraction of retrieved chunks relevant to the question
    const questionEmb    = await embedText(question);
    // Threshold of 0.3 — large single-chunk docs naturally score lower
    // because one embedding covers many topics. 0.3 means "at least somewhat relevant".
    const relevantChunks = chunks.filter((c) => c.similarity > 0.3).length;
    contextRecall        = relevantChunks / chunks.length;
  }

  return {
    answerRelevance:  parseFloat(answerRelevance.toFixed(3)),
    faithfulness:     faithfulness !== null ? parseFloat(Number(faithfulness).toFixed(3)) : null,
    contextRecall:    contextRecall !== null ? parseFloat(contextRecall.toFixed(3)) : null,
    interpretation: {
      answerRelevance: interpretScore(answerRelevance),
      faithfulness:    faithfulness !== null ? interpretScore(faithfulness) : 'N/A (no RAG)',
    },
  };
}

function interpretScore(score) {
  if (score >= 0.85) return 'Excellent';
  if (score >= 0.70) return 'Good';
  if (score >= 0.55) return 'Fair';
  return 'Poor';
}

export default router;
