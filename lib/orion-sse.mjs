/**
 * Consume complete Server-Sent Event frames from an arbitrary network chunk.
 * Supports LF/CRLF/CR line endings, multiple data lines, and a final frame
 * without the terminating blank line. Returns the unconsumed partial frame.
 */
export function consumeSseBuffer(buffer, onEvent, { flush = false } = {}) {
  const normalized = String(buffer || "").replace(/\r\n?/g, "\n");
  const frames = normalized.split("\n\n");
  const remainder = flush ? "" : frames.pop() || "";
  if (flush && frames.length === 0 && normalized.trim()) frames.push(normalized);
  else if (flush && frames.length > 0 && frames[frames.length - 1]?.trim()) {
    // split() leaves the final unterminated frame as the last item.
    frames.push(frames.pop());
  }

  for (const frame of frames) {
    const dataLines = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""));
    if (!dataLines.length) continue;
    const data = dataLines.join("\n").trim();
    if (!data || data === "[DONE]") continue;
    try {
      onEvent(JSON.parse(data));
    } catch {
      // Ignore malformed or non-JSON frames; do not interrupt the stream.
    }
  }
  return remainder;
}
