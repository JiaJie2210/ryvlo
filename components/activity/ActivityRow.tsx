"use client";

/**
 * ActivityRow — flat row inside the feed card. Design 06 §4 + §2.5.
 *   36px action-type squircle (module-tinted icon)
 *   Inter 14px sentence (the action summary, object already bolded by the writer)
 *   reason line 12px ink-soft ("triggered by …")
 *   right: timestamp (tnum) + status pill + DRY RUN badge + ghost Undo
 * Undo shows only when undo_type='api_call' AND the row is not already undone.
 * Reverted rows: opacity-60 + struck "reverted" pill.
 */

import { useState } from "react";
import {
  Mail,
  Send,
  CreditCard,
  FileText,
  Receipt,
  CalendarClock,
  RefreshCw,
  Rocket,
  ShieldAlert,
  PlusCircle,
  PencilLine,
  type LucideIcon,
} from "lucide-react";
import clsx from "clsx";
import type { ActionType, ActionStatus, UndoType } from "@/lib/db/types";

export interface ActivityRowData {
  id: string;
  action_type: ActionType;
  status: ActionStatus;
  actor: "agent" | "user";
  summary: string;
  error: string | null;
  amount_cents: number | null;
  currency: string | null;
  recipient: string | null;
  entity_ref: string | null;
  undo_type: UndoType;
  undone_at: string | null;
  created_at: string;
}

type Tint = "crm" | "projects" | "ops" | "money" | "ryvlo";

/** Action type → icon + tint + which filter "group" it belongs to. */
const META: Record<
  ActionType,
  { icon: LucideIcon; tint: Tint; group: "email" | "money" | "scheduling" | "ops" | "crm" }
> = {
  gmail_create_draft: { icon: FileText, tint: "ryvlo", group: "email" },
  gmail_send_email: { icon: Send, tint: "crm", group: "email" },
  stripe_create_payment_link: { icon: CreditCard, tint: "money", group: "money" },
  stripe_send_invoice: { icon: Receipt, tint: "money", group: "money" },
  stripe_refund_prep: { icon: Receipt, tint: "money", group: "money" },
  calendly_single_use_link: { icon: CalendarClock, tint: "projects", group: "scheduling" },
  make_retry_dlq: { icon: RefreshCw, tint: "ops", group: "ops" },
  vercel_redeploy: { icon: Rocket, tint: "ops", group: "ops" },
  sentry_ack_issue: { icon: ShieldAlert, tint: "ops", group: "ops" },
  local_create: { icon: PlusCircle, tint: "crm", group: "crm" },
  local_update: { icon: PencilLine, tint: "crm", group: "crm" },
};

const FALLBACK = { icon: Mail, tint: "ryvlo" as Tint, group: "email" as const };

const SOFT_BG: Record<Tint, string> = {
  crm: "bg-crm-soft",
  projects: "bg-projects-soft",
  ops: "bg-ops-soft",
  money: "bg-money-soft",
  ryvlo: "bg-ryvlo-soft",
};
const DEEP_TEXT: Record<Tint, string> = {
  crm: "text-crm-deep",
  projects: "text-projects-deep",
  ops: "text-ops-deep",
  money: "text-money-deep",
  ryvlo: "text-ryvlo-600",
};

const STATUS_PILL: Record<ActionStatus, { label: string; cls: string }> = {
  success: { label: "done", cls: "bg-good-soft text-good-deep" },
  pending: { label: "running", cls: "bg-ryvlo-soft text-ryvlo-600" },
  error: { label: "failed", cls: "bg-bad-soft text-bad-deep" },
  blocked: { label: "blocked", cls: "bg-warn-soft text-warn-deep" },
  dry_run: { label: "dry run", cls: "bg-clay-3 text-ink-soft" },
  undone: { label: "reverted", cls: "bg-clay-3 text-ink-soft line-through" },
};

export function actionGroup(t: ActionType): "email" | "money" | "scheduling" | "ops" | "crm" {
  return (META[t] ?? FALLBACK).group;
}

function relTime(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Human reason line from the action's entity reference / actor. */
function reasonLine(row: ActivityRowData): string | null {
  if (row.actor === "user") return "Done by you";
  if (row.entity_ref) {
    const [kind, ...rest] = row.entity_ref.split(":");
    const ref = rest.join(":");
    return `Triggered by ${kind}${ref ? ` ${ref}` : ""}`;
  }
  return "Ryvlo, autonomously";
}

export function ActivityRow({
  row,
  onUndone,
  showDate = false,
}: {
  row: ActivityRowData;
  onUndone?: (id: string) => void;
  showDate?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [localUndone, setLocalUndone] = useState(row.undone_at != null);
  const [failed, setFailed] = useState<string | null>(null);

  const meta = META[row.action_type] ?? FALLBACK;
  const Icon = meta.icon;
  const undone = localUndone || row.status === "undone";
  const isDryRun = row.status === "dry_run";
  const pill = STATUS_PILL[undone ? "undone" : row.status] ?? STATUS_PILL.success;
  const canUndo = row.undo_type === "api_call" && !undone && row.status === "success";
  const reason = reasonLine(row);

  async function undoNow() {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch(`/api/actions/${row.id}/undo`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (res.ok && data.ok) {
        setLocalUndone(true);
        onUndone?.(row.id);
      } else {
        setFailed(data.message ?? "Undo failed");
      }
    } catch {
      setFailed("Undo failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={clsx(
        "flex items-start gap-3 py-3",
        undone && "opacity-60",
      )}
    >
      <span
        className={clsx(
          "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px]",
          SOFT_BG[meta.tint],
        )}
      >
        <Icon size={18} strokeWidth={2.25} className={DEEP_TEXT[meta.tint]} />
      </span>

      <div className="min-w-0 flex-1">
        <p className="font-sans text-[14px] leading-snug text-ink">{row.summary}</p>
        {reason && <p className="mt-0.5 font-sans text-[12px] text-ink-soft">{reason}</p>}
        {row.status === "error" && row.error && (
          <p className="mt-0.5 font-sans text-[12px] text-bad-deep">{row.error}</p>
        )}
        {failed && <p className="mt-0.5 font-sans text-[12px] text-bad-deep">{failed}</p>}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span
          className="tnum font-sans text-[12px] text-ink-faint"
          title={new Date(row.created_at).toLocaleString()}
        >
          {showDate ? clockTime(row.created_at) : relTime(row.created_at)}
        </span>
        <div className="flex items-center gap-1.5">
          {isDryRun && (
            <span className="rounded-full bg-clay-3 px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-soft">
              dry run
            </span>
          )}
          <span
            className={clsx(
              "rounded-full px-2 py-0.5 font-display text-[11px] font-extrabold",
              pill.cls,
            )}
          >
            {pill.label}
          </span>
          {canUndo && (
            <button
              type="button"
              onClick={undoNow}
              disabled={busy}
              className="clay-pressable rounded-[10px] bg-clay-2 px-2.5 py-1 font-display text-[12px] font-extrabold text-ink hover:bg-clay-3 disabled:pointer-events-none disabled:opacity-50"
            >
              {busy ? "…" : "Undo"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
