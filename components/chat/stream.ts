/**
 * SSE client for POST /api/agent/chat.
 *
 * Wire contract (route → browser; see lib/agent/runner.ts `WireEvent`):
 *   text/event-stream, each frame `data: <json>\n\n`, json one of:
 *     { type:'delta',      text }
 *     { type:'tool_start', name, summary }
 *     { type:'tool_done',  actionId, status, summary }
 *     { type:'done',       runId, costUsd, numTurns }
 *     { type:'error',      message }
 *
 * We can't use EventSource (it's GET-only); we POST and read the body stream
 * by hand with a ReadableStream reader, buffering across chunk boundaries.
 *
 * Special cases:
 *  - 409  → caller-facing "busy" signal (Ryvlo already mid-run).
 *  - other non-2xx → surfaced through onError.
 *  - mid-stream disconnect (reader throws / closes without `done`) → onError.
 */

export type WireEvent =
  | { type: "delta"; text: string }
  | { type: "tool_start"; name: string; summary: string }
  | { type: "tool_done"; actionId: string | null; status: string; summary: string }
  | { type: "done"; runId: string; costUsd: number; numTurns: number }
  | { type: "error"; message: string };

export interface StreamHandlers {
  onEvent: (ev: WireEvent) => void;
  /** Terminal: the run errored, disconnected, or returned a bad status. */
  onError: (message: string, kind: "busy" | "http" | "network") => void;
  /** Terminal: the stream closed cleanly (after a `done` or graceful EOF). */
  onClose: () => void;
}

/**
 * Opens the chat stream. Returns nothing; lifecycle is driven via handlers.
 * Pass an AbortSignal to cancel (e.g. drawer unmount / kill switch).
 */
export async function streamChat(
  message: string,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/agent/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
      signal,
    });
  } catch (e) {
    if (signal.aborted) {
      handlers.onClose();
      return;
    }
    handlers.onError(
      e instanceof Error ? e.message : "Could not reach Ryvlo.",
      "network",
    );
    return;
  }

  if (res.status === 409) {
    handlers.onError("Ryvlo is busy right now.", "busy");
    return;
  }
  if (!res.ok || !res.body) {
    handlers.onError(
      `Ryvlo couldn't respond (${res.status}).`,
      "http",
    );
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawTerminal = false; // `done` or `error` event seen

  const flushFrame = (frame: string) => {
    // An SSE frame may contain multiple `data:` lines; per our wire each frame
    // is a single `data: <json>` but we stay tolerant of folded lines.
    const dataLines = frame
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart());
    if (dataLines.length === 0) return;
    const payload = dataLines.join("\n");
    if (!payload) return;
    let ev: WireEvent;
    try {
      ev = JSON.parse(payload) as WireEvent;
    } catch {
      return; // ignore malformed frame rather than killing the stream
    }
    if (ev.type === "error") {
      sawTerminal = true;
      handlers.onError(ev.message || "Ryvlo hit an error.", "http");
      return;
    }
    if (ev.type === "done") sawTerminal = true;
    handlers.onEvent(ev);
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // Frames are separated by a blank line (\n\n). Process complete frames.
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        flushFrame(frame);
      }
    }
    // Drain any trailing frame with no terminating blank line.
    if (buffer.trim()) flushFrame(buffer);

    if (!sawTerminal) {
      // Stream ended without a done/error event → treat as a drop.
      handlers.onError("Ryvlo's reply was cut off.", "network");
      return;
    }
    handlers.onClose();
  } catch (e) {
    if (signal.aborted) {
      handlers.onClose();
      return;
    }
    handlers.onError(
      e instanceof Error ? e.message : "Connection to Ryvlo dropped.",
      "network",
    );
  }
}
