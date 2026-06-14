"use client";

/**
 * TODAY — Calendly meetings as a time-rail. Design 06 §2.2 (span 4, sky tint).
 * Each row: local start time on a left rail + invitee/name. The next upcoming
 * meeting gets a live "in 25m" chip. Meetings arrive pre-filtered to the local
 * day by todayOverview(); we only format + sort client-side.
 */

import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { ClayCard } from "@/components/ui/Clay";

export interface TodayMeeting {
  calendly_uri: string;
  name: string | null;
  start_time: string | null;
  end_time: string | null;
  invitee_name: string | null;
  invitee_email: string | null;
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function untilLabel(iso: string, now: number): string | null {
  const diff = Date.parse(iso) - now;
  if (diff < 0) return null;
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `in ${Math.max(1, mins)}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `in ${h}h ${m}m` : `in ${h}h`;
}

export function TodayCard({ meetings }: { meetings: TodayMeeting[] }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const rows = [...meetings]
    .filter((m) => m.start_time)
    .sort((a, b) => Date.parse(a.start_time!) - Date.parse(b.start_time!));

  // Index of the first not-yet-started meeting → gets the "next" treatment.
  const nextIdx = now == null ? -1 : rows.findIndex((m) => Date.parse(m.start_time!) >= now);

  return (
    <ClayCard tint="projects" icon={CalendarDays} title="Today" className="h-full">
      {rows.length === 0 ? (
        <p className="font-sans text-[14px] text-ink-soft">No meetings on the calendar today.</p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((m, i) => {
            const isNext = i === nextIdx;
            const until = now != null && isNext ? untilLabel(m.start_time!, now) : null;
            const label =
              m.invitee_name || m.name || m.invitee_email || "Meeting";
            return (
              <li key={m.calendly_uri} className="flex items-stretch gap-3 py-2">
                <div className="flex w-14 shrink-0 flex-col items-end pt-0.5">
                  <span className="tnum font-display text-[13px] font-extrabold text-ink">
                    {fmtTime(m.start_time!)}
                  </span>
                </div>
                <div className="relative flex flex-col items-center">
                  <span
                    className={
                      isNext
                        ? "mt-1 h-2.5 w-2.5 rounded-full bg-projects ring-[3px] ring-projects-soft"
                        : "mt-1.5 h-2 w-2 rounded-full bg-clay-3"
                    }
                  />
                  {i < rows.length - 1 && <span className="w-0.5 flex-1 bg-clay-3" />}
                </div>
                <div className="min-w-0 flex-1 pb-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-sans text-[14px] font-medium text-ink">
                      {label}
                    </span>
                    {until && (
                      <span className="shrink-0 rounded-full bg-projects-soft px-2 py-0.5 font-display text-[11px] font-extrabold text-projects-deep">
                        {until}
                      </span>
                    )}
                  </div>
                  {m.name && m.invitee_name && (
                    <span className="truncate font-sans text-[12px] text-ink-soft">{m.name}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </ClayCard>
  );
}
