/**
 * EvalPanel.jsx — Displays evaluation metrics for the last RAG response.
 *
 * CONCEPT: Why display evals in the UI?
 * ──────────────────────────────────────
 * Evals aren't just for CI pipelines — showing them in the UI helps you:
 *  - Understand WHY a response was good or bad
 *  - See which chunks were retrieved and whether they were relevant
 *  - Spot hallucination (low faithfulness score) immediately
 *  - Learn how semantic similarity scores map to response quality
 *
 * In production, eval dashboards feed into monitoring/alerting systems.
 */

export function EvalPanel({ evalData, isLoading, onRefresh }) {
  if (isLoading) {
    return (
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
          Eval Scores
        </h3>
        <div className="space-y-2">
          {['Answer Relevance', 'Faithfulness', 'Context Recall'].map((label) => (
            <div key={label}>
              <div className="flex justify-between text-xs text-gray-500 mb-1">
                <span>{label}</span>
                <span>—</span>
              </div>
              <div className="h-1.5 bg-gray-700 rounded animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!evalData) {
    return (
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
          Eval Scores
        </h3>
        <p className="text-xs text-gray-500">
          Enable RAG and send a message to see quality metrics.
        </p>
        <button
          onClick={onRefresh}
          className="text-xs text-blue-400 hover:text-blue-300 transition-colors"
        >
          Refresh scores
        </button>
      </div>
    );
  }

  const { metrics, chunksRetrieved, cachedResponse, latencyMs, retrievedSources } = evalData;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
          Eval Scores
        </h3>
        <button
          onClick={onRefresh}
          className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
        >
          Refresh
        </button>
      </div>

      {/* Stat pills */}
      <div className="flex gap-1.5 flex-wrap">
        <span className="text-xs bg-gray-700 text-gray-300 rounded-full px-2 py-0.5">
          {latencyMs}ms
        </span>
        <span className="text-xs bg-gray-700 text-gray-300 rounded-full px-2 py-0.5">
          {chunksRetrieved} chunks
        </span>
        {cachedResponse && (
          <span className="text-xs bg-yellow-500/20 text-yellow-400 rounded-full px-2 py-0.5">
            ⚡ cached
          </span>
        )}
      </div>

      {/* Metric bars */}
      <div className="space-y-2.5">
        <MetricBar
          label="Answer Relevance"
          score={metrics.answerRelevance}
          interpretation={metrics.interpretation?.answerRelevance}
          tooltip="How closely the answer addresses the question (0–1)"
        />
        <MetricBar
          label="Faithfulness"
          score={metrics.faithfulness}
          interpretation={metrics.interpretation?.faithfulness}
          tooltip="How grounded the answer is in retrieved context (0–1)"
        />
        <MetricBar
          label="Context Recall"
          score={metrics.contextRecall}
          interpretation={null}
          tooltip="Fraction of retrieved chunks relevant to the question"
        />
      </div>

      {/* Retrieved sources */}
      {retrievedSources?.length > 0 && (
        <div>
          <p className="text-xs text-gray-500 mb-1.5">Retrieved sources:</p>
          <div className="space-y-1.5">
            {retrievedSources.map((src, i) => (
              <div key={i} className="text-xs bg-gray-800 rounded p-2 border border-gray-700">
                <div className="flex justify-between mb-0.5">
                  <span className="text-blue-400 truncate">{src.source}</span>
                  <span className="text-gray-500 flex-shrink-0 ml-2">
                    {(src.similarity * 100).toFixed(0)}%
                  </span>
                </div>
                <p className="text-gray-500 line-clamp-2">{src.preview}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MetricBar({ label, score, interpretation, tooltip }) {
  if (score === null || score === undefined) {
    return (
      <div>
        <div className="flex justify-between text-xs mb-1">
          <span className="text-gray-400">{label}</span>
          <span className="text-gray-600">N/A</span>
        </div>
        <div className="h-1.5 bg-gray-700 rounded" />
      </div>
    );
  }

  const pct   = Math.round(score * 100);
  const color =
    score >= 0.85 ? 'bg-green-500'  :
    score >= 0.70 ? 'bg-yellow-500' :
    score >= 0.55 ? 'bg-orange-500' :
                    'bg-red-500';

  return (
    <div title={tooltip}>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-gray-400">{label}</span>
        <span className="text-gray-300 font-mono">
          {pct}% {interpretation && <span className="text-gray-500">({interpretation})</span>}
        </span>
      </div>
      <div className="h-1.5 bg-gray-700 rounded overflow-hidden">
        <div
          className={`h-full ${color} rounded transition-all duration-700`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
