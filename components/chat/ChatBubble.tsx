"use client";

/**
 * ChatBubble — one turn in the conversation.
 * Design canon: docs/design/06-ui-clay-design.md §4 (ChatBubble row).
 *   Ryvlo:  bg-ryvlo-soft text-ink rounded-[18px] rounded-bl-[6px] + tiny avatar.
 *   User :  clay-card recipe   rounded-[18px] rounded-br-[6px].
 *   Action receipts render INSIDE Ryvlo bubbles as mini ActivityRow chips.
 *   Streaming: three 6px ryvlo-300 dots, staggered bounce.
 */

import clsx from "clsx";
import { Check, Loader2, X } from "lucide-react";
import { Ryvlo } from "@/components/mascot/Ryvlo";
import type { ChatMessage, ChatReceipt } from "./types";

/* ----------------------------- typing dots ----------------------------- */

/** Three staggered-bounce dots — the only "Ryvlo is composing" affordance. */
export function TypingDots() {
  return (
    <span
      className="inline-flex items-center gap-1"
      role="status"
      aria-label="Ryvlo is typing"
    >
      <style>{`
        @keyframes ryvlo-chat-dot { 0%,80%,100% { transform: translateY(0); opacity:.55 } 40% { transform: translateY(-4px); opacity:1 } }
      `}</style>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="block h-1.5 w-1.5 rounded-full bg-ryvlo-300"
          style={{
            animation: "ryvlo-chat-dot 1.2s ease-in-out infinite",
            animationDelay: `${i * 0.16}s`,
          }}
        />
      ))}
    </span>
  );
}

/* --------------------------- receipt chip ----------------------------- */

/** Mini ActivityRow chip for a tool_start/tool_done pair, inside a Ryvlo bubble. */
function ReceiptChip({ receipt }: { receipt: ChatReceipt }) {
  const running = receipt.status === "running";
  const failed = receipt.status === "error" || receipt.status === "failed";
  const tone = failed ? "bad" : running ? "ryvlo" : "good";

  const ring =
    tone === "bad"
      ? "bg-bad-soft text-bad-deep"
      : tone === "good"
        ? "bg-good-soft text-good-deep"
        : "bg-clay-2 text-ink-soft";

  const Icon = failed ? X : running ? Loader2 : Check;

  const chip = (
    <span
      className={clsx(
        "inline-flex max-w-full items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 font-sans text-[12px] font-medium",
        ring,
      )}
    >
      <Icon
        size={13}
        strokeWidth={2.5}
        className={clsx("shrink-0", running && "animate-spin")}
        aria-hidden
      />
      <span className="truncate">{receipt.summary}</span>
    </span>
  );

  // Resolved actions deep-link to the activity feed; running/unknown stay static.
  if (receipt.actionId && !running) {
    return (
      <a
        href={`/activity?action=${encodeURIComponent(receipt.actionId)}`}
        className="block w-fit max-w-full transition hover:brightness-[0.97]"
        title="View in activity feed"
      >
        {chip}
      </a>
    );
  }
  return <div className="w-fit max-w-full">{chip}</div>;
}

/* ----------------------------- bubble --------------------------------- */

export function ChatBubble({ message }: { message: ChatMessage }) {
  const isRyvlo = message.role === "ryvlo";
  const hasText = message.text.length > 0;
  const showDots = isRyvlo && message.streaming && !hasText && message.receipts.length === 0;

  return (
    <div
      className={clsx(
        "animate-fade-up flex w-full gap-2",
        isRyvlo ? "justify-start" : "justify-end",
      )}
    >
      {isRyvlo && (
        <span className="mt-auto mb-0.5 shrink-0">
          <Ryvlo state={message.error ? "alert" : "idle"} size={28} />
        </span>
      )}

      <div
        className={clsx(
          "flex max-w-[85%] flex-col gap-2 px-4 py-3 text-[14px] leading-relaxed",
          isRyvlo
            ? message.error
              ? "rounded-[18px] rounded-bl-[6px] bg-bad-soft text-bad-deep"
              : "rounded-[18px] rounded-bl-[6px] bg-ryvlo-soft text-ink"
            : "clay-card rounded-[18px] rounded-br-[6px] text-ink",
        )}
      >
        {hasText && (
          <p className="whitespace-pre-wrap break-words font-sans">{message.text}</p>
        )}

        {showDots && <TypingDots />}

        {/* Action receipts, oldest → newest, beneath the prose. */}
        {message.receipts.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {message.receipts.map((r) => (
              <ReceiptChip key={r.key} receipt={r} />
            ))}
          </div>
        )}

        {/* Trailing dots when text is already streaming alongside it. */}
        {isRyvlo && message.streaming && (hasText || message.receipts.length > 0) && (
          <span className="opacity-80">
            <TypingDots />
          </span>
        )}

        {/* Subtle cost footnote, once the run completes. */}
        {isRyvlo && !message.streaming && message.costUsd !== null && message.costUsd > 0 && (
          <span className="font-sans text-[11px] tabular-nums text-ink-faint">
            ${message.costUsd.toFixed(message.costUsd < 0.01 ? 4 : 3)}
          </span>
        )}
      </div>
    </div>
  );
}
