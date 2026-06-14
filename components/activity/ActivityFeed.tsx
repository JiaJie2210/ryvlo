"use client";

/**
 * ActivityFeed — Design 06 §2.5 + §4. Day-grouped agent_actions feed with
 * client-side filter chips (type groups / agent-or-me / reverted). Rows are
 * server-read and paginated with ?before=<iso>; "Load more" navigates to the
 * next page (older than the current oldest row) and accumulates via the URL.
 * Filtering is purely visual — it never re-fetches.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import clsx from "clsx";
import { ActivityRow, actionGroup, type ActivityRowData } from "@/components/activity/ActivityRow";
import { EmptyState } from "@/components/ui/EmptyState";

type TypeGroup = "email" | "money" | "scheduling" | "ops" | "crm";
type ActorFilter = "all" | "agent" | "me";

const TYPE_CHIPS: { key: TypeGroup; label: string }[] = [
  { key: "email", label: "Email" },
  { key: "money", label: "Money" },
  { key: "scheduling", label: "Scheduling" },
  { key: "ops", label: "Ops" },
  { key: "crm", label: "CRM" },
];

/** "Mon, Jun 14" style heading for a local day. */
function dayKey(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date(today.getTime() - 86_400_000);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, today)) return "Today";
  if (sameDay(d, yest)) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(
        "clay-pressable rounded-full px-3.5 py-1.5 font-display text-[12px] font-extrabold transition-colors",
        active
          ? "bg-ryvlo-500 text-white shadow-clay"
          : "bg-clay-2 text-ink-soft hover:bg-clay-3",
      )}
    >
      {children}
    </button>
  );
}

export function ActivityFeed({
  rows,
  nextBefore,
}: {
  rows: ActivityRowData[];
  /** ISO timestamp of the oldest row → drives the "Load more" link, or null. */
  nextBefore: string | null;
}) {
  const [types, setTypes] = useState<Set<TypeGroup>>(new Set());
  const [actor, setActor] = useState<ActorFilter>("all");
  const [revertedOnly, setRevertedOnly] = useState(false);
  // Locally-undone rows update immediately so the "reverted" filter stays honest.
  const [undoneIds, setUndoneIds] = useState<Set<string>>(new Set());

  const toggleType = (k: TypeGroup) =>
    setTypes((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (types.size > 0 && !types.has(actionGroup(r.action_type))) return false;
      if (actor === "agent" && r.actor !== "agent") return false;
      if (actor === "me" && r.actor !== "user") return false;
      const isReverted = r.status === "undone" || r.undone_at != null || undoneIds.has(r.id);
      if (revertedOnly && !isReverted) return false;
      return true;
    });
  }, [rows, types, actor, revertedOnly, undoneIds]);

  // Group the filtered rows by local day, preserving newest-first order.
  const groups = useMemo(() => {
    const out: { key: string; rows: ActivityRowData[] }[] = [];
    for (const r of filtered) {
      const k = dayKey(r.created_at);
      const last = out[out.length - 1];
      if (last && last.key === k) last.rows.push(r);
      else out.push({ key: k, rows: [r] });
    }
    return out;
  }, [filtered]);

  return (
    <div className="flex flex-col gap-5">
      {/* Filter chips */}
      <div className="flex flex-wrap items-center gap-2">
        {TYPE_CHIPS.map((c) => (
          <Chip key={c.key} active={types.has(c.key)} onClick={() => toggleType(c.key)}>
            {c.label}
          </Chip>
        ))}
        <span className="mx-1 h-5 w-px bg-clay-3" />
        <Chip active={actor === "agent"} onClick={() => setActor(actor === "agent" ? "all" : "agent")}>
          Ryvlo
        </Chip>
        <Chip active={actor === "me"} onClick={() => setActor(actor === "me" ? "all" : "me")}>
          Me
        </Chip>
        <span className="mx-1 h-5 w-px bg-clay-3" />
        <Chip active={revertedOnly} onClick={() => setRevertedOnly((v) => !v)}>
          Reverted
        </Chip>
      </div>

      {/* Feed */}
      {filtered.length === 0 ? (
        <div className="clay-card p-5">
          <EmptyState
            title={rows.length === 0 ? "No activity yet" : "Nothing matches"}
            description={
              rows.length === 0
                ? "Every action Ryvlo (or you) takes is logged here — drafts, sends, payment links, redeploys."
                : "Try clearing a filter to see more."
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((g) => (
            <section key={g.key}>
              <h2 className="mb-2 px-1 font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
                {g.key}
              </h2>
              <div className="clay-card divide-y divide-clay-2 px-5 py-1">
                {g.rows.map((r) => (
                  <ActivityRow
                    key={r.id}
                    row={r}
                    showDate
                    onUndone={(id) => setUndoneIds((prev) => new Set(prev).add(id))}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Pagination — server ?before= */}
      {nextBefore && (
        <div className="flex justify-center">
          <Link
            href={`/activity?before=${encodeURIComponent(nextBefore)}`}
            className="clay-pressable inline-flex items-center gap-1.5 rounded-[16px] bg-clay-2 px-5 py-2.5 font-display text-[13px] font-extrabold text-ink hover:bg-clay-3"
          >
            Load older <ChevronDown size={15} strokeWidth={2.5} />
          </Link>
        </div>
      )}
    </div>
  );
}
