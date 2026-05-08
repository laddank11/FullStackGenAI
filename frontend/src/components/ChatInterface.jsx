/**
 * ChatInterface.jsx — Main chat panel.
 *
 * Orchestrates:
 *  - useConversation() — manages message history
 *  - useStreamingChat() — handles the SSE stream
 *  - RAG toggle — switches between plain chat and document-grounded chat
 *  - Input box + send/stop button
 */

import { useState, useRef, useEffect }  from 'react';
import { MessageList }                   from './MessageList.jsx';
import { useStreamingChat }              from '../hooks/useStreamingChat.js';
import { useConversation }               from '../hooks/useConversation.js';

export function ChatInterface({ onEvalReady }) {
  const [input,  setInput]  = useState('');
  // Persist RAG toggle in localStorage so it survives page refreshes
  const [useRag, setUseRag] = useState(() => localStorage.getItem('useRag') === 'true');

  const toggleRag = (val) => {
    setUseRag(val);
    localStorage.setItem('useRag', val);
  };
  const inputRef            = useRef(null);

  const {
    messages,
    sessionId,   // passed up to App so it can fetch eval scores for this session
    addUserMessage,
    addAssistantPlaceholder,
    appendToAssistant,
    finalizeAssistant,
    setAssistantError,
    getOpenAIMessages,
    clearConversation,
  } = useConversation();

  const { sendMessage, stopStreaming, isStreaming } = useStreamingChat();

  // Focus the input when the component mounts
  useEffect(() => { inputRef.current?.focus(); }, []);

  const handleSubmit = async (e) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || isStreaming) return;

    setInput('');

    // 1. Add the user message to the conversation UI immediately
    addUserMessage(text);

    // 2. Add an empty assistant placeholder (shows skeleton + cursor while streaming)
    const assistantId = addAssistantPlaceholder();

    // 3. Build the full message history to send to the backend
    //    (includes all previous turns so the LLM has conversation context)
    const messages = getOpenAIMessages(text);

    // 4. Start streaming
    await sendMessage({
      messages,
      sessionId,
      useRag,
      onToken: (token) => {
        appendToAssistant(assistantId, token);
      },
      onComplete: ({ cached }) => {
        finalizeAssistant(assistantId, { cached });
        // Pass sessionId up so App.jsx can fetch eval scores for this session
        if (useRag) onEvalReady?.(sessionId);
      },
      onError: (errorMsg) => {
        setAssistantError(assistantId, errorMsg);
      },
    });
  };

  // Submit on Enter (Shift+Enter = new line)
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="flex flex-col h-full">

      {/* ── Toolbar ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-700">
        <div className="flex items-center gap-3">
          {/* RAG toggle — click anywhere on the row to toggle */}
          <button
            type="button"
            onClick={() => toggleRag(!useRag)}
            className="flex items-center gap-2 cursor-pointer select-none"
          >
            <div className={`relative w-9 h-5 rounded-full transition-colors
              ${useRag ? 'bg-blue-600' : 'bg-gray-600'}`}
            >
              <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform
                ${useRag ? 'translate-x-4' : 'translate-x-0.5'}`} />
            </div>
            <span className="text-sm text-gray-300">
              {useRag ? '📚 RAG enabled' : '💬 Plain chat'}
            </span>
          </button>

          {useRag && (
            <span className="text-xs text-gray-500">
              Searches your uploaded documents
            </span>
          )}
        </div>

        {/* Clear button */}
        {messages.length > 0 && (
          <button
            onClick={clearConversation}
            className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
          >
            Clear
          </button>
        )}
      </div>

      {/* ── Message list ─────────────────────────────────────────────── */}
      <MessageList messages={messages} isStreaming={isStreaming} />

      {/* ── Input area ───────────────────────────────────────────────── */}
      <div className="px-4 py-3 border-t border-gray-700">
        <form onSubmit={handleSubmit} className="flex gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={useRag ? 'Ask about your documents…' : 'Ask anything…'}
            rows={1}
            disabled={isStreaming}
            className="flex-1 bg-gray-700 text-gray-100 placeholder-gray-500 rounded-xl px-4 py-2.5
                       text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500
                       disabled:opacity-50 min-h-[42px] max-h-[200px]"
            style={{ fieldSizing: 'content' }}
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={stopStreaming}
              className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm rounded-xl
                         transition-colors flex-shrink-0"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-40
                         text-white text-sm rounded-xl transition-colors flex-shrink-0"
            >
              Send
            </button>
          )}
        </form>
        <p className="text-xs text-gray-600 mt-1.5 text-center">
          Enter to send · Shift+Enter for new line
        </p>
      </div>
    </div>
  );
}
