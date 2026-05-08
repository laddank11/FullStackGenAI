/**
 * MessageBubble.jsx — Renders a single chat message.
 *
 * Features:
 *  - Markdown rendering via react-markdown (LLMs output markdown)
 *  - Blinking cursor while the message is still streaming
 *  - "Cached" badge when the response came from the semantic cache
 *  - Error state styling
 */

import ReactMarkdown from 'react-markdown';

export function MessageBubble({ message }) {
  const isUser      = message.role === 'user';
  const isStreaming  = message.isStreaming;
  const isCached    = message.cached;
  const isError     = message.isError;

  if (isUser) {
    return (
      <div className="flex justify-end px-4 py-2">
        <div className="max-w-[80%] bg-blue-600 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm">
          {message.content}
        </div>
      </div>
    );
  }

  // Assistant message
  return (
    <div className="flex gap-3 px-4 py-3">
      {/* AI avatar */}
      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-500 to-blue-500
                      flex items-center justify-center text-white text-xs font-bold flex-shrink-0 mt-0.5">
        AI
      </div>

      <div className="flex-1 min-w-0">
        {/* Badges row */}
        {(isCached || isError) && (
          <div className="flex gap-2 mb-1">
            {isCached && (
              <span className="text-xs bg-yellow-500/20 text-yellow-400 border border-yellow-500/30
                               rounded-full px-2 py-0.5">
                ⚡ Cached response
              </span>
            )}
            {isError && (
              <span className="text-xs bg-red-500/20 text-red-400 border border-red-500/30
                               rounded-full px-2 py-0.5">
                ⚠ Error
              </span>
            )}
          </div>
        )}

        {/* Message content — rendered as Markdown */}
        <div className={`text-sm text-gray-100 prose prose-invert prose-sm max-w-none
                         ${isStreaming ? 'cursor-blink' : ''}
                         ${isError ? 'text-red-400' : ''}`}>
          {message.content
            ? <ReactMarkdown>{message.content}</ReactMarkdown>
            : isStreaming
              ? <span className="text-gray-500 italic">Thinking…</span>
              : null
          }
        </div>

        {/* Timestamp */}
        <div className="text-xs text-gray-600 mt-1">
          {message.timestamp?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>
    </div>
  );
}
