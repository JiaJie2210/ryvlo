"use client";

/**
 * Latest brief hero card — Design 06 §2.2 "latest brief hero card". Renders the
 * most recent note where kind='brief' created today. Floating depth (clay-float),
 * mascot face, the brief title + a clamped body preview, and a relative timestamp.
 * Markdown body is shown as lightly-formatted plain text (no md lib in v1).
 */

import { Ryvlo } from "@/components/mascot/Ryvlo";
import { useAgent } from "@/components/agent/AgentContext";

export interface BriefData {
  id: string;
  title: string | null;
  body_md: string;
  created_at: string;
}

/** Strip the heaviest markdown so the preview reads as clean prose. */
function plainPreview(md: string, max = 360): string {
  const text = md
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>]/g, "")
    .replace(/^\s*[-•]\s+/gm, "• ")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

export function BriefHero({ brief }: { brief: BriefData }) {
  const { state } = useAgent();
  const when = new Date(brief.created_at).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <div className="clay-float p-6">
      <div className="flex items-start gap-4">
        <span className="shrink-0">
          <Ryvlo state={state} size={56} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-ryvlo-soft px-2.5 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-[0.06em] text-ryvlo-600">
              Today&apos;s brief
            </span>
            <span className="tnum font-sans text-[12px] text-ink-faint">{when}</span>
          </div>
          <h2 className="mt-2 font-display text-[20px] font-black tracking-tight text-ink">
            {brief.title ?? "Morning brief"}
          </h2>
          <p className="mt-2 whitespace-pre-line font-sans text-[14px] leading-relaxed text-ink-soft">
            {plainPreview(brief.body_md)}
          </p>
        </div>
      </div>
    </div>
  );
}
