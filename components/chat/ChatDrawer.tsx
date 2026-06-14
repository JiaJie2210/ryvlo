"use client";

// STUB — Phase 1 shell only. The chat agent phase replaces this file.
// Contract: keep the export name `ChatDrawer` with no props.
// Opens/closes via the window event "ryvlo:toggle-chat" (dispatched by the
// dock mascot button) and the ⌘J shortcut.

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Ryvlo } from "@/components/mascot/Ryvlo";
import { useAgent } from "@/components/agent/AgentContext";

const CHAT_TOGGLE_EVENT = "ryvlo:toggle-chat";

export function ChatDrawer() {
  const [open, setOpen] = useState(false);
  const { state } = useAgent();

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

  const stateLabel =
    state === "off"
      ? "asleep"
      : state === "thinking"
        ? "thinking…"
        : state === "acting"
          ? "working…"
          : "ready";

  return (
    <aside
      aria-label="Chat with Ryvlo"
      aria-hidden={!open}
      className={`clay-float fixed bottom-4 right-4 top-4 z-40 flex w-[400px] flex-col transition-transform duration-[250ms] ease-out ${
        open ? "translate-x-0" : "translate-x-[calc(100%+32px)]"
      }`}
    >
      {/* Header */}
      <header className="flex items-center gap-3 px-5 py-4">
        <Ryvlo state={state} size={40} />
        <div className="flex flex-col">
          <span className="font-display text-[17px] font-extrabold text-ink">Ryvlo</span>
          <span className="text-[12px] text-ink-soft">{stateLabel}</span>
        </div>
        <button
          type="button"
          aria-label="Minimize chat"
          onClick={() => setOpen(false)}
          className="clay-pressable ml-auto flex h-9 w-9 items-center justify-center rounded-[12px] text-ink-soft hover:bg-clay-2 hover:text-ink"
        >
          <X size={18} strokeWidth={2.25} />
        </button>
      </header>

      {/* Body — stub copy until the chat phase lands */}
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
        <p className="font-display text-[17px] font-extrabold text-ink">
          chat coming online
        </p>
        <p className="text-[13px] text-ink-soft">
          Ryvlo&apos;s conversation engine is being wired up. Check back soon.
        </p>
      </div>
    </aside>
  );
}
