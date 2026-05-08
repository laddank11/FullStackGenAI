/**
 * useConversation.js — Manages conversation history state.
 *
 * CONCEPT: Conversation state management
 * ───────────────────────────────────────
 * An LLM has no memory between API calls — it's stateless.
 * To have a "conversation", we send the full message history with
 * every request. This hook manages that history in React state.
 *
 * Message shape:
 *   { id, role: 'user'|'assistant', content, timestamp, isStreaming? }
 *
 * We also track a sessionId per conversation, used to fetch eval scores.
 */

import { useState, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';

export function useConversation() {
  const [messages,   setMessages]   = useState([]);
  const [sessionId,  setSessionId]  = useState(() => uuidv4());
  const [evalData,   setEvalData]   = useState(null);
  const [loadingEval, setLoadingEval] = useState(false);

  /** Add a user message to history. Returns the new message object. */
  const addUserMessage = useCallback((content) => {
    const message = {
      id:        uuidv4(),
      role:      'user',
      content,
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, message]);
    return message;
  }, []);

  /**
   * Add an empty assistant message as a placeholder, then return its ID.
   * The streaming hook will call appendToAssistant() to fill it in.
   */
  const addAssistantPlaceholder = useCallback(() => {
    const id = uuidv4();
    setMessages((prev) => [
      ...prev,
      { id, role: 'assistant', content: '', isStreaming: true, timestamp: new Date() },
    ]);
    return id;
  }, []);

  /** Append a token to the current assistant message (called per token during streaming) */
  const appendToAssistant = useCallback((messageId, token) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId
          ? { ...msg, content: msg.content + token }
          : msg
      )
    );
  }, []);

  /** Mark the assistant message as done (removes the streaming cursor) */
  const finalizeAssistant = useCallback((messageId, { cached } = {}) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId
          ? { ...msg, isStreaming: false, cached }
          : msg
      )
    );
  }, []);

  /** Replace a streaming message with an error state */
  const setAssistantError = useCallback((messageId, errorText) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId
          ? { ...msg, content: errorText, isStreaming: false, isError: true }
          : msg
      )
    );
  }, []);

  /**
   * Build the messages array in the format OpenAI expects.
   * Only includes role + content (no UI-specific fields).
   */
  const getOpenAIMessages = useCallback((includeCurrentInput = '') => {
    const history = messages
      .filter((m) => !m.isError && m.content.trim())
      .map(({ role, content }) => ({ role, content }));

    if (includeCurrentInput) {
      history.push({ role: 'user', content: includeCurrentInput });
    }

    return history;
  }, [messages]);

  /** Fetch eval scores for the current session from the backend */
  const fetchEval = useCallback(async () => {
    setLoadingEval(true);
    try {
      const res  = await fetch(`/api/eval/${sessionId}`);
      const data = await res.json();
      setEvalData(data);
    } catch {
      // Eval is non-critical — fail silently
    } finally {
      setLoadingEval(false);
    }
  }, [sessionId]);

  /** Start a new conversation */
  const clearConversation = useCallback(() => {
    setMessages([]);
    setSessionId(uuidv4());
    setEvalData(null);
  }, []);

  return {
    messages,
    sessionId,
    evalData,
    loadingEval,
    addUserMessage,
    addAssistantPlaceholder,
    appendToAssistant,
    finalizeAssistant,
    setAssistantError,
    getOpenAIMessages,
    fetchEval,
    clearConversation,
  };
}
