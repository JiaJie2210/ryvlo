"use client";

/**
 * ChatDrawer — Ryvlo's live conversation panel.
 *
 * Design canon:
 *   docs/design/06-ui-clay-design.md §2.3 (drawer geometry + slide-in) and
 *   §4 ChatBubble; docs/design/05-agent-core-design.md §1 (SSE streaming).
 *
 * Geometry: fixed right-4 top-4 bottom-4, w-[400px], clay-float, slide in/out
 * via translate-x over 250ms. Toggled by the window CustomEvent
 * "ryvlo:toggle-chat" (dispatched by the dock mascot button — see Dock.tsx) and
 * by ⌘J / Ctrl-J. Esc closes.
 *
 * Wire: POST /api/agent/chat { message } → text/event-stream. We read the body
 * stream by hand (components/chat/stream.ts), appending delta text, spawning
 * receipt chips on tool_start, resolving them on tool_done, finalizing on done
 * (subtle cost), and rendering a red error bubble on error / disconnect.
 *
 * Conversation state: ONE rolling conversation held in client state. It resets
 * on page reload (Phase 1 — the server resumes its SDK session, but the visible
 * transcript is intentionally not rehydrated; see components/chat/types.ts).
 *
 * Mounted once in app/layout.tsx (do not edit there). Consumes AgentContext
 * (kill switch + mascot state) read-only.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Send } from "lucide-react";
import { Ryvlo } from "@/components/mascot/Ryvlo";
import { useAgent } from "@/components/agent/AgentContext";
import { ClayButton } from "@/components/ui/Clay";
import { ChatBubble } from "./ChatBubble";
import { streamChat, type WireEvent } from "./stream";
import type { ChatMessage } from "./types";

/** Window event the dock mascot button dispatches; documented in Dock.tsx. */
const CHAT_TOGGLE_EVENT = "ryvlo:toggle-chat";

let idCounter = 0;
const nextId = () => `m${++idCounter}-${Date.now().toString(36)}`;

/** Strip the SDK prefix already? No — runner sends a clean name; just titleize. */
function prettySummary(summary: string, fallbackName: string): string {
  return summary || fallbackName.replace(/_/g, " ");
}

export function ChatDrawer() {
  const { state, killSwitch } = useAgent();

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // id of the Ryvlo bubble currently being streamed into.
  const activeBotIdRef = useRef<string | null>(null);

  /* ----------------------- open / close lifecycle ---------------------- */

  useEffect(() => {
    const onToggle = () => setOpen((o) => !o);
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener(CHAT_TOGGLE_EVENT, onToggle);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(CHAT_TOGGLE_EVENT, onToggle);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Focus the input when the drawer opens.
  useEffect(() => {
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus(), 260);
      return () => clearTimeout(t);
    }
  }, [open]);

  // Abort any in-flight stream if the component unmounts.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Auto-scroll to newest content on any change.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open]);

  /* --------------------------- bubble mutators ------------------------- */

  const patchBot = useCallback(
    (id: string, fn: (m: ChatMessage) => ChatMessage) => {
      setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));
    },
    [],
  );

  const handleEvent = useCallback(
    (botId: string, ev: WireEvent) => {
      switch (ev.type) {
        case "delta":
          patchBot(botId, (m) => ({ ...m, text: m.text + ev.text }));
          break;
        case "tool_start":
          patchBot(botId, (m) => ({
            ...m,
            receipts: [
              ...m.receipts,
              {
                key: `${ev.name}-${m.receipts.length}-${Date.now()}`,
                name: ev.name,
                summary: prettySummary(ev.summary, ev.name),
                status: "running",
                actionId: null,
              },
            ],
          }));
          break;
        case "tool_done":
          patchBot(botId, (m) => {
            // Resolve the most recent still-running chip for this tool.
            const receipts = [...m.receipts];
            for (let i = receipts.length - 1; i >= 0; i--) {
              if (receipts[i].status === "running") {
                receipts[i] = {
                  ...receipts[i],
                  status: ev.status,
                  actionId: ev.actionId,
                  summary: prettySummary(ev.summary, receipts[i].name),
                };
                break;
              }
            }
            return { ...m, receipts };
          });
          break;
        case "done":
          patchBot(botId, (m) => ({
            ...m,
            streaming: false,
            costUsd: ev.costUsd,
          }));
          break;
        // `error` is delivered through onError below, not here.
      }
    },
    [patchBot],
  );

  /* ------------------------------ send -------------------------------- */

  const send = useCallback(() => {
    const text = draft.trim();
    if (!text || streaming || killSwitch) return;

    const userMsg: ChatMessage = {
      id: nextId(),
      role: "user",
      text,
      receipts: [],
      streaming: false,
      error: false,
      costUsd: null,
    };
    const botId = nextId();
    const botMsg: ChatMessage = {
      id: botId,
      role: "ryvlo",
      text: "",
      receipts: [],
      streaming: true,
      error: false,
      costUsd: null,
    };

    setMessages((prev) => [...prev, userMsg, botMsg]);
    setDraft("");
    setStreaming(true);
    activeBotIdRef.current = botId;

    const controller = new AbortController();
    abortRef.current = controller;

    void streamChat(
      text,
      {
        onEvent: (ev) => handleEvent(botId, ev),
        onError: (message, kind) => {
          patchBot(botId, (m) => ({
            ...m,
            streaming: false,
            error: true,
            // Keep any partial text; append the failure as its own line.
            text:
              kind === "busy"
                ? "Ryvlo is busy with another task right now. Give it a moment, then try again."
                : m.text
                  ? `${m.text}\n\n${message}`
                  : message,
          }));
          setStreaming(false);
          activeBotIdRef.current = null;
        },
        onClose: () => {
          patchBot(botId, (m) => ({ ...m, streaming: false }));
          setStreaming(false);
          activeBotIdRef.current = null;
        },
      },
      controller.signal,
    );
  }, [draft, streaming, killSwitch, handleEvent, patchBot]);

  const onInputKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  /* ----------------------------- labels ------------------------------- */

  const stateLabel = killSwitch
    ? "asleep"
    : streaming
      ? state === "acting"
        ? "working…"
        : "thinking…"
      : state === "thinking"
        ? "thinking…"
        : state === "acting"
          ? "working…"
          : "ready";

  const inputDisabled = killSwitch;
  const sendDisabled = inputDisabled || streaming || draft.trim().length === 0;

  /* ------------------------------ render ------------------------------ */

  return (
    <aside
      aria-label="Chat with Ryvlo"
      aria-hidden={!open}
      // When closed, `inert` removes the whole subtree from tab order AND the
      // a11y tree — supersedes the manual aria-hidden + pointer-events-none and
      // stops keyboard Tab from reaching the hidden textarea / Send / Minimize.
      inert={!open}
      className={`clay-float fixed z-40 flex flex-col overflow-hidden transition-transform duration-[250ms] ease-out
        inset-x-2 bottom-2 top-2 rounded-[28px]
        md:inset-x-auto md:bottom-4 md:right-4 md:top-4 md:w-[400px] ${
        open ? "translate-x-0" : "pointer-events-none translate-x-[calc(100%+2.5rem)]"
      }`}
    >
      {/* Header */}
      <header className="flex items-center gap-3 px-5 py-4">
        <Ryvlo state={killSwitch ? "off" : streaming ? "thinking" : state} size={40} />
        <div className="flex min-w-0 flex-col">
          <span className="font-display text-[17px] font-extrabold leading-tight text-ink">
            Ryvlo
          </span>
          <span className="text-[12px] text-ink-soft">{stateLabel}</span>
        </div>
        <button
          type="button"
          aria-label="Minimize chat"
          title="Minimize (Esc)"
          onClick={() => setOpen(false)}
          className="clay-pressable ml-auto flex h-9 w-9 items-center justify-center rounded-[12px] text-ink-soft hover:bg-clay-2 hover:text-ink"
        >
          <Minus size={18} strokeWidth={2.5} />
        </button>
      </header>

      <span className="mx-5 h-px shrink-0 bg-clay-2" />

      {/* Body — conversation */}
      <div
        ref={scrollRef}
        className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 ? (
          <div className="m-auto flex flex-col items-center gap-3 px-6 text-center">
            <Ryvlo state={killSwitch ? "off" : "idle"} size={96} />
            <p className="font-display text-[17px] font-extrabold text-ink">
              {killSwitch ? "Ryvlo is asleep" : "Ask Ryvlo anything"}
            </p>
            <p className="text-[13px] text-ink-soft">
              {killSwitch
                ? "Flip the AUTO switch in the dock to wake it up."
                : "Money, meetings, ops, clients — Ryvlo can look it up or take care of it."}
            </p>
          </div>
        ) : (
          messages.map((m) => <ChatBubble key={m.id} message={m} />)
        )}
      </div>

      {/* Footer — input well + send */}
      <footer className="pb-safe flex items-end gap-2 px-4 pb-4 pt-2">
        <div
          className="flex-1"
          title={inputDisabled ? "Ryvlo is off — flip the AUTO switch to chat." : undefined}
        >
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onInputKey}
            disabled={inputDisabled}
            rows={1}
            placeholder={inputDisabled ? "Ryvlo is off…" : "Message Ryvlo…"}
            aria-label="Message Ryvlo"
            className="max-h-32 min-h-[44px] w-full resize-none rounded-[16px] bg-bg-deep px-4 py-3 font-sans text-[14px] leading-snug text-ink shadow-clay-well placeholder:text-ink-faint focus:outline-none focus:ring-[3px] focus:ring-ryvlo-500/35 disabled:cursor-not-allowed disabled:opacity-50 disabled:saturate-50"
          />
        </div>
        <ClayButton
          type="button"
          size="md"
          tone="ryvlo"
          onClick={send}
          disabled={sendDisabled}
          aria-label="Send message"
          title={
            killSwitch
              ? "Ryvlo is off"
              : streaming
                ? "Ryvlo is replying…"
                : "Send (Enter)"
          }
          className="h-11 w-11 shrink-0 !px-0"
        >
          <Send size={18} strokeWidth={2.5} />
        </ClayButton>
      </footer>
    </aside>
  );
}
