"use client";

// Settings → Notifications. macOS notifications (lib/notify.ts) are a "go look
// at Ryvlo" nudge. Per-category toggles + quiet hours. Keys: notify_{category}
// ('on'/'off') and quiet_hours ('22-7'). Critical alerts ignore quiet hours by
// design — noted in the copy.

import { useState } from "react";
import { Bell } from "lucide-react";
import { Section } from "./Section";
import { ClayToggle } from "@/components/ui/Clay";
import { Stepper } from "./Stepper";
import type { NotifyCategory } from "@/lib/notify";

const CATEGORIES: Array<{ key: NotifyCategory; label: string; hint: string }> = [
  { key: "sends", label: "Sends & money", hint: "When Ryvlo executes a real email or money action" },
  { key: "critical", label: "Critical alerts", hint: "Token failures, errors — always pushes, even in quiet hours" },
  { key: "failures", label: "Run failures", hint: "When an agent run errors out" },
  { key: "brief", label: "Morning brief ready", hint: "When the daily brief is written" },
];

function patchSetting(key: string, value: string) {
  return fetch("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value }),
  });
}

export interface NotificationsSectionProps {
  flags: Record<NotifyCategory, boolean>;
  /** "22-7" → [22, 7] */
  quietHours: string;
}

export function NotificationsSection({ flags, quietHours }: NotificationsSectionProps) {
  const [state, setState] = useState(flags);
  const parsed = quietHours.split("-").map((x) => parseInt(x, 10));
  const [start, setStart] = useState(Number.isNaN(parsed[0]) ? 22 : parsed[0]);
  const [end, setEnd] = useState(Number.isNaN(parsed[1]) ? 7 : parsed[1]);

  function toggle(key: NotifyCategory, next: boolean) {
    setState((prev) => ({ ...prev, [key]: next }));
    void patchSetting(`notify_${key}`, next ? "on" : "off");
  }

  function commitQuiet(s: number, e: number) {
    void patchSetting("quiet_hours", `${s}-${e}`);
  }

  return (
    <Section
      title="Notifications"
      description="Desktop nudges from Ryvlo. They never deep-link — they just say “go look”."
      icon={Bell}
      tint="projects"
    >
      <div className="flex flex-col divide-y divide-clay-2">
        {CATEGORIES.map((c) => (
          <div key={c.key} className="flex items-center justify-between gap-3 py-3">
            <div className="flex flex-col">
              <span className="font-sans text-[14px] text-ink">{c.label}</span>
              <span className="font-sans text-[12px] text-ink-faint">{c.hint}</span>
            </div>
            <ClayToggle
              checked={state[c.key]}
              ariaLabel={`${c.label} notifications`}
              onChange={(next) => toggle(c.key, next)}
            />
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[16px] bg-bg-deep px-4 py-3 shadow-clay-well">
        <span className="font-sans text-[14px] text-ink">Quiet hours</span>
        <div className="flex items-center gap-2">
          <Stepper
            value={start}
            min={0}
            max={23}
            suffix=":00"
            onChange={(n) => {
              setStart(n);
              commitQuiet(n, end);
            }}
          />
          <span className="font-sans text-[13px] text-ink-soft">to</span>
          <Stepper
            value={end}
            min={0}
            max={23}
            suffix=":00"
            onChange={(n) => {
              setEnd(n);
              commitQuiet(start, n);
            }}
          />
        </div>
        <span className="font-sans text-[12px] text-ink-faint">
          Non-critical notifications stay silent in this window.
        </span>
      </div>
    </Section>
  );
}
