/**
 * SkeletonLoader.jsx — Animated placeholder shown while waiting for the
 * first token of a streaming response.
 *
 * CONCEPT: Perceived latency
 * ───────────────────────────
 * Users tolerate waiting much better when they see *something* happening.
 * A skeleton loader (animated grey bars that mimic the shape of content)
 * signals "the response is coming" rather than making the app look frozen.
 *
 * We show this from the moment the user submits until the first token arrives.
 * Once tokens start streaming, we replace this with the real content.
 */
export function SkeletonLoader() {
  return (
    <div className="flex gap-3 px-4 py-3">
      {/* Avatar placeholder */}
      <div className="w-8 h-8 rounded-full bg-gray-700 animate-pulse flex-shrink-0 mt-1" />

      {/* Text line placeholders */}
      <div className="flex-1 space-y-2 pt-1">
        <div className="h-3 bg-gray-700 rounded animate-pulse w-3/4" />
        <div className="h-3 bg-gray-700 rounded animate-pulse w-full" />
        <div className="h-3 bg-gray-700 rounded animate-pulse w-5/6" />
        <div className="h-3 bg-gray-700 rounded animate-pulse w-2/3" />
      </div>
    </div>
  );
}
