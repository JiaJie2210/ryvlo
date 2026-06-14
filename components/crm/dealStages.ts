// Fixed CRM pipeline stages — the order is the schema's DealStage union.
// 6 columns, never user-editable (Phase 1). "won"/"lost" are terminal.

import type { DealStage } from "@/lib/db/types";

export interface StageDef {
  key: DealStage;
  label: string;
}

export const DEAL_STAGES: StageDef[] = [
  { key: "lead", label: "Lead" },
  { key: "qualified", label: "Qualified" },
  { key: "proposal", label: "Proposal" },
  { key: "negotiation", label: "Negotiation" },
  { key: "won", label: "Won" },
  { key: "lost", label: "Lost" },
];

export const STAGE_LABEL: Record<DealStage, string> = Object.fromEntries(
  DEAL_STAGES.map((s) => [s.key, s.label]),
) as Record<DealStage, string>;

/** Deal row shape the CRM board consumes (deals joined with their client name). */
export interface DealCard {
  id: string;
  client_id: string | null;
  client_name: string | null;
  title: string;
  value_cents: number | null;
  currency: string;
  stage: DealStage;
  next_step: string | null;
  /** Most recent of stage_changed_at / updated_at — drives "last touch". */
  last_touch: string;
}

/** Minimal client row for the deal-creation picker. */
export interface ClientOption {
  id: string;
  name: string;
}

/** "$1,200" from cents; "—" when no value. Whole dollars (deal values are coarse). */
export function formatDealValue(cents: number | null, currency = "USD"): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

/** Compact "3d" / "5h" / "now" relative-past label. */
export function lastTouchLabel(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "now";
  const s = Math.floor(ms / 1000);
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}
