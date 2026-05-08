/**
 * useStreamingChat.js — The most important hook in this project.
 *
 * CONCEPT: Consuming an SSE Stream in React
 * ──────────────────────────────────────────
 * The browser's native EventSource API only supports GET requests.
 * We need POST (to send the message body), so we use fetch() instead
 * and read the response as a ReadableStream.
 *
 * The loop pattern:
 *
 *   const reader = response.body.getReader();   // get a stream reader
 *   while (true) {
 *     const { done, value } = await reader.read(); // read next chunk of bytes
 *     if (done) break;
 *     // decode bytes → string, parse SSE format, update state
 *   }
 *
 * Each call to reader.read() blocks until the next chunk arrives from
 * the server — this is how streaming works at the network level.
 *
 * SSE format reminder (what we parse):
 *   "data: {"token":"Hello"}\n\ndata: {"token":" world"}\n\ndata: [DONE]\n\n"
 */

import { useState, useCallback, useRef } from 'react';

const API_BASE = '/api';

export function useStreamingChat() {
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError]             = useState(null);

  // Ref to allow cancelling a stream mid-flight (e.g. user clicks Stop)
  const abortControllerRef = useRef(null);

  /**
   * Send a chat message and stream the response.
   *
   * @param {object[]} messages    - Full conversation history + current message
   * @param {string}   sessionId   - Used to fetch eval scores after completion
   * @param {boolean}  useRag      - Whether to use RAG (document retrieval)
   * @param {function} onToken     - Called with each token string as it arrives
   * @param {function} onComplete  - Called when streaming is done
   * @param {function} onError     - Called if something goes wrong
   */
  const sendMessage = useCallback(async ({
    messages,
    sessionId,
    useRag = false,
    onToken,
    onComplete,
    onError,
  }) => {
    setIsStreaming(true);
    setError(null);

    // AbortController lets us cancel the fetch (and the stream) at any time
    abortControllerRef.current = new AbortController();

    try {
      // ── Step 1: Open the SSE connection ────────────────────────────────
      // We use fetch() (not EventSource) because we need to POST a body.
      const response = await fetch(`${API_BASE}/chat`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ messages, sessionId, useRag }),
        signal:  abortControllerRef.current.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      // ── Step 2: Get a reader for the response body stream ───────────────
      const reader  = response.body.getReader();
      const decoder = new TextDecoder();
      let   buffer  = ''; // accumulate partial chunks (network can split them)

      // ── Step 3: Read loop — runs until server sends [DONE] ──────────────
      while (true) {
        const { done, value } = await reader.read();

        if (done) break; // stream closed by server

        // Decode the raw bytes into a string
        buffer += decoder.decode(value, { stream: true });

        // SSE messages are separated by "\n\n"
        // One network chunk may contain multiple SSE messages,
        // or a message may be split across chunks — the buffer handles both cases.
        const lines = buffer.split('\n\n');

        // The last element may be an incomplete message — keep it in the buffer
        buffer = lines.pop();

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;

          const payload = line.slice(6).trim(); // strip "data: " prefix

          // "[DONE]" is the end-of-stream sentinel
          if (payload === '[DONE]') break;

          try {
            const parsed = JSON.parse(payload);

            if (parsed.error) {
              onError?.(parsed.error);
              break;
            }

            if (parsed.token) {
              onToken?.(parsed.token); // update UI with each token
            }

            if (parsed.done) {
              onComplete?.({ cached: parsed.cached });
            }
          } catch {
            // Malformed JSON chunk — skip it
          }
        }
      }

    } catch (err) {
      // AbortError is expected when user cancels — don't treat it as an error
      if (err.name !== 'AbortError') {
        const msg = 'Failed to connect to the AI service. Is the backend running?';
        setError(msg);
        onError?.(msg);
      }
    } finally {
      setIsStreaming(false);
    }
  }, []);

  /** Cancel the current stream */
  const stopStreaming = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  }, []);

  return { sendMessage, stopStreaming, isStreaming, error };
}
