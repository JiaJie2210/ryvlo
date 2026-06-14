// macOS notifications via osascript — zero dependencies. A "go look at Ryvlo"
// nudge, not a deep link. Per-category settings + quiet hours.

import { execFile } from "node:child_process";
import { db } from "@/lib/db";
import { localNow } from "@/lib/time";
import { redact } from "@/lib/secrets";

export type NotifyCategory = "sends" | "critical" | "failures" | "brief";

function setting(key: string): string | undefined {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value;
}

function inQuietHours(): boolean {
  const raw = setting("quiet_hours") ?? "22-7";
  const [startS, endS] = raw.split("-").map((x) => parseInt(x, 10));
  if (Number.isNaN(startS) || Number.isNaN(endS)) return false;
  const { hour } = localNow();
  return startS > endS ? hour >= startS || hour < endS : hour >= startS && hour < endS;
}

export function notify(category: NotifyCategory, title: string, body: string): void {
  if (setting(`notify_${category}`) !== "on") return;
  if (category !== "critical" && inQuietHours()) return;
  // redact() before the osascript sink so this external sink is safe regardless
  // of caller (CLAUDE.md #6 — every external sink redacts). Double-redacting an
  // already-redacted string is harmless.
  const esc = (s: string) => redact(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').slice(0, 200);
  execFile(
    "osascript",
    ["-e", `display notification "${esc(body)}" with title "Ryvlo" subtitle "${esc(title)}"`],
    () => {
      /* fire and forget */
    }
  );
}
