/**
 * App.jsx — Root component and layout.
 *
 * Layout: two-column
 *  Left sidebar:  DocumentUpload + EvalPanel
 *  Right main:    ChatInterface
 */

import { useState, useCallback } from 'react';
import { ChatInterface }  from './components/ChatInterface.jsx';
import { DocumentUpload } from './components/DocumentUpload.jsx';
import { EvalPanel }      from './components/EvalPanel.jsx';

export default function App() {
  // We lift sessionId + eval data up to App so EvalPanel can be in the sidebar
  // while ChatInterface controls when to refresh it
  const [evalData,    setEvalData]    = useState(null);
  const [loadingEval, setLoadingEval] = useState(false);
  const [sessionId,   setSessionId]   = useState(null);

  // Called by ChatInterface when a RAG response completes
  const handleEvalReady = useCallback(async (sid) => {
    if (!sid) return;
    setSessionId(sid);
    setLoadingEval(true);
    try {
      const res  = await fetch(`/api/eval/${sid}`);
      if (res.ok) {
        const data = await res.json();
        setEvalData(data);
      }
    } catch { /* non-critical */ }
    finally { setLoadingEval(false); }
  }, []);

  const handleRefreshEval = useCallback(async () => {
    if (!sessionId) return;
    setLoadingEval(true);
    try {
      const res  = await fetch(`/api/eval/${sessionId}`);
      if (res.ok) setEvalData(await res.json());
    } catch { /* non-critical */ }
    finally { setLoadingEval(false); }
  }, [sessionId]);

  return (
    <div className="h-screen bg-gray-900 text-gray-100 flex flex-col">

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="flex-shrink-0 border-b border-gray-700 px-6 py-3 flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500 to-blue-500
                        flex items-center justify-center text-sm font-bold">
          AI
        </div>
        <div>
          <h1 className="text-sm font-semibold">FullStack GenAI</h1>
          <p className="text-xs text-gray-500">Streaming · RAG · Evals · Semantic Cache</p>
        </div>
      </header>

      {/* ── Body ───────────────────────────────────────────────────────── */}
      <div className="flex flex-1 min-h-0">

        {/* Left sidebar */}
        <aside className="w-72 flex-shrink-0 border-r border-gray-700 flex flex-col gap-6
                          p-4 overflow-y-auto">
          <DocumentUpload />
          <div className="border-t border-gray-700" />
          <EvalPanel
            evalData={evalData}
            isLoading={loadingEval}
            onRefresh={handleRefreshEval}
          />
        </aside>

        {/* Main chat area */}
        <main className="flex-1 min-w-0 flex flex-col">
          <ChatInterface onEvalReady={handleEvalReady} />
        </main>

      </div>
    </div>
  );
}
