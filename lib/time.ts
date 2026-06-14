// Local-timezone day boundaries for business logic (caps, "today", overdue).
// HARD RULE: never use SQLite date('now') for business days — it's UTC.
// All timestamps are stored as ISO-8601 UTC strings; these helpers produce
// UTC ISO bounds corresponding to LOCAL calendar days, passed as query params.

import { db } from "@/lib/db";

export function nowIso(): string {
  return new Date().toISOString();
}

/** Timezone for business-day math: settings override, else the Mac's TZ. */
export function ryvloTimezone(): string {
  try {
    const row = db
      .prepare("SELECT value FROM settings WHERE key = 'timezone'")
      .get() as { value: string } | undefined;
    if (row?.value) return row.value;
  } catch {
    // settings table not migrated yet (boot order) — fall through
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Y/M/D + H/M of an instant in a timezone. */
function partsIn(tz: string, d: Date) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour === "24" ? "0" : p.hour),
    minute: Number(p.minute),
  };
}

/** UTC offset (ms) of `tz` at instant `d`. */
function tzOffsetMs(tz: string, d: Date): number {
  const p = partsIn(tz, d);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  const truncated = new Date(Math.floor(d.getTime() / 60000) * 60000);
  return asUtc - truncated.getTime();
}

/**
 * [start, end) of the local calendar day containing `at` (default: now),
 * as UTC ISO strings — ready to be passed to SQL `WHERE created_at >= ? AND created_at < ?`.
 */
export function dayBoundsUtc(at: Date = new Date(), tz: string = ryvloTimezone()): {
  startUtc: string;
  endUtc: string;
} {
  const p = partsIn(tz, at);
  // local midnight expressed as if it were UTC, then corrected by the offset at that moment
  let guess = new Date(Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0));
  guess = new Date(guess.getTime() - tzOffsetMs(tz, guess));
  // DST edge: re-correct once with the offset at the guessed instant
  const corrected = new Date(
    Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0) - tzOffsetMs(tz, guess)
  );
  const start = corrected;
  const end = new Date(start.getTime() + 24 * 3600 * 1000 + 3600 * 1000); // overshoot then re-derive
  const pe = partsIn(tz, end);
  const endCorrected = new Date(
    Date.UTC(pe.year, pe.month - 1, pe.day, 0, 0, 0) - tzOffsetMs(tz, end)
  );
  return { startUtc: start.toISOString(), endUtc: endCorrected.toISOString() };
}

/** Local hour (0-23) and ISO weekday (1=Mon..7=Sun) right now — for the scheduler. */
export function localNow(tz: string = ryvloTimezone()): {
  hour: number;
  minute: number;
  isoWeekday: number;
  dateKey: string; // YYYY-MM-DD local — for "did X already run today"
} {
  const d = new Date();
  const p = partsIn(tz, d);
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" });
  const wd = fmt.format(d);
  const map: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  const mm = String(p.month).padStart(2, "0");
  const dd = String(p.day).padStart(2, "0");
  return {
    hour: p.hour,
    minute: p.minute,
    isoWeekday: map[wd] ?? 1,
    dateKey: `${p.year}-${mm}-${dd}`,
  };
}

/**
 * Start of the local calendar day N business days (Mon-Fri) before today, as a
 * UTC ISO bound — for chase cooldowns. Calendar-day granularity (not a rolling
 * clock instant): the cutoff is local midnight of that day, so the deny matches
 * its copy ("within the last N business days") regardless of the time of day an
 * action ran (critique #4: one action per entity per business day).
 */
export function businessDaysAgoUtc(n: number, tz: string = ryvloTimezone()): string {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" });
  let d = new Date();
  let remaining = n;
  while (remaining > 0) {
    d = new Date(d.getTime() - 24 * 3600 * 1000);
    const w = fmt.format(d);
    if (w !== "Sat" && w !== "Sun") remaining--;
  }
  // Snap to the start of that local day so the window is a day boundary.
  return dayBoundsUtc(d, tz).startUtc;
}
