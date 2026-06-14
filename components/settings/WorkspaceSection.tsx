"use client";

// Settings → Workspace: timezone (drives cap resets, "today", brief times),
// display currency, and the daily brief / wrap hours. All via
// PATCH /api/settings {key,value}. Empty timezone = follow the Mac's system TZ.

import { useState } from "react";
import { Globe2 } from "lucide-react";
import { Section } from "./Section";
import { Stepper } from "./Stepper";

function patchSetting(key: string, value: string) {
  return fetch("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value }),
  });
}

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "SGD", "JPY"];

export interface WorkspaceSectionProps {
  timezone: string;
  systemTimezone: string;
  currency: string;
  briefHour: number;
  wrapHour: number;
}

export function WorkspaceSection({
  timezone,
  systemTimezone,
  currency,
  briefHour,
  wrapHour,
}: WorkspaceSectionProps) {
  const [tz, setTz] = useState(timezone);
  const [cur, setCur] = useState(currency);
  const [brief, setBrief] = useState(briefHour);
  const [wrap, setWrap] = useState(wrapHour);

  return (
    <Section
      title="Workspace"
      description="Timezone, currency, and when Ryvlo checks in each day."
      icon={Globe2}
      tint="crm"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="font-sans text-[12px] text-ink-soft">Timezone</span>
          <input
            value={tz}
            placeholder={`System (${systemTimezone})`}
            onChange={(e) => setTz(e.target.value)}
            onBlur={() => void patchSetting("timezone", tz.trim())}
            className="h-11 w-full rounded-[16px] bg-bg-deep px-4 font-sans text-[14px] text-ink shadow-clay-well placeholder:text-ink-faint focus:outline-none focus:ring-[3px] focus:ring-ryvlo-500/35"
          />
          <span className="font-sans text-[11px] text-ink-faint">
            IANA name like <code className="font-mono">Europe/London</code>. Blank follows your Mac.
          </span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-sans text-[12px] text-ink-soft">Display currency</span>
          <select
            value={cur}
            onChange={(e) => {
              setCur(e.target.value);
              void patchSetting("default_currency", e.target.value);
            }}
            className="h-11 w-full rounded-[16px] bg-bg-deep px-3 font-sans text-[14px] text-ink shadow-clay-well focus:outline-none focus:ring-[3px] focus:ring-ryvlo-500/35"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-sans text-[12px] text-ink-soft">Morning brief hour</span>
          <Stepper
            value={brief}
            min={0}
            max={23}
            suffix=":00"
            onChange={(n) => {
              setBrief(n);
              void patchSetting("brief_hour", String(n));
            }}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-sans text-[12px] text-ink-soft">Evening wrap hour</span>
          <Stepper
            value={wrap}
            min={0}
            max={23}
            suffix=":00"
            onChange={(n) => {
              setWrap(n);
              void patchSetting("wrap_hour", String(n));
            }}
          />
        </label>
      </div>
    </Section>
  );
}
