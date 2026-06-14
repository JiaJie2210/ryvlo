"use client";

// Card 6 of Setup: Gmail, collapsed as "Phase 2". Read sync (IMAP App Password)
// and direct send land later (docs/design/03 + 08 #21); for now this is an
// honest placeholder so the checklist tells the whole story. Collapsible.

import { useState } from "react";
import { ChevronDown, Mail } from "lucide-react";
import { ClayCard } from "@/components/ui/Clay";

export function GmailCard() {
  const [open, setOpen] = useState(false);

  return (
    <ClayCard className="animate-fade-up">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 text-left"
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-clay-3">
          <Mail size={22} strokeWidth={2.25} className="text-ink-soft" />
        </span>
        <span className="flex-1">
          <span className="flex items-center gap-2">
            <span className="font-display text-[17px] font-extrabold text-ink">Gmail</span>
            <span className="rounded-full bg-clay-3 px-2 py-0.5 font-sans text-[11px] font-semibold text-ink-soft">
              Phase 2
            </span>
          </span>
        </span>
        <ChevronDown
          size={18}
          strokeWidth={2.5}
          className={"text-ink-faint transition-transform " + (open ? "rotate-180" : "")}
        />
      </button>

      {open && (
        <p className="mt-3 font-sans text-[13px] text-ink-soft">
          Inbox sync needs a Gmail App Password (2-Step Verification required), and
          drafting follow-ups runs through the Gmail MCP connector. Both arrive in a
          later phase — Ryvlo never auto-sends email in v1.
        </p>
      )}
    </ClayCard>
  );
}
