/**
 * MessageList.jsx — Scrollable list of chat messages.
 *
 * Auto-scrolls to the bottom as new tokens arrive during streaming.
 * Shows a skeleton loader when waiting for the first token.
 */

import { useEffect, useRef } from 'react';
import { MessageBubble }     from './MessageBubble.jsx';
import { SkeletonLoader }    from './SkeletonLoader.jsx';

export function MessageList({ messages, isStreaming }) {
  const bottomRef = useRef(null);

  // Auto-scroll to bottom whenever messages change (new token, new message)
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Show skeleton when streaming has started but no assistant content yet
  const showSkeleton =
    isStreaming &&
    messages.length > 0 &&
    messages[messages.length - 1]?.role === 'user';

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-500 gap-3 p-8">
        <div className="text-5xl">🤖</div>
        <p className="text-lg font-medium text-gray-400">How can I help you today?</p>
        <p className="text-sm text-center max-w-sm">
          Ask me anything, or upload a document and ask questions about it using RAG.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto chat-scroll py-4 space-y-1">
      {messages.map((msg) => (
        <MessageBubble key={msg.id} message={msg} />
      ))}

      {showSkeleton && <SkeletonLoader />}

      {/* Invisible div at the bottom — we scroll to this */}
      <div ref={bottomRef} />
    </div>
  );
}
