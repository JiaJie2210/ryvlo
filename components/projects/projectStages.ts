// Project delivery stages — the order is the schema's ProjectStatus union.
// Linear (not kanban): planned → active → review → delivered → archived.

import type { ProjectStatus, ProjectType } from "@/lib/db/types";

export interface ProjectStageDef {
  key: ProjectStatus;
  label: string;
}

export const PROJECT_STAGES: ProjectStageDef[] = [
  { key: "planned", label: "Planned" },
  { key: "active", label: "Active" },
  { key: "review", label: "Review" },
  { key: "delivered", label: "Delivered" },
  { key: "archived", label: "Archived" },
];

export const PROJECT_STAGE_INDEX: Record<ProjectStatus, number> = Object.fromEntries(
  PROJECT_STAGES.map((s, i) => [s.key, i]),
) as Record<ProjectStatus, number>;

export const PROJECT_TYPE_LABEL: Record<ProjectType, string> = {
  crm_setup: "CRM setup",
  website: "Website",
  automation: "Automation",
  other: "Other",
};

/** Vercel health derived from the latest mirrored deployment state. */
export type VercelHealth = "good" | "warn" | "bad";

/** Row shape the Projects board consumes. */
export interface ProjectRow {
  id: string;
  client_id: string | null;
  client_name: string | null;
  name: string;
  type: ProjectType | null;
  status: ProjectStatus;
  due_date: string | null;
  notes: string | null;
  vercel_project_id: string | null;
  /** Latest deployment state for the linked Vercel project (null = none yet). */
  vercel_state: string | null;
}

/** Minimal client row for the new-project picker. */
export interface ClientOption {
  id: string;
  name: string;
}

export interface Countdown {
  tone: "good" | "warn" | "bad";
  label: string;
  overdue: boolean;
}

/**
 * Deadline countdown chip state (06 §2.4):
 *   warn-soft  < 72h remaining
 *   bad-soft   overdue
 *   good-soft  otherwise / delivered.
 * `delivered` and `archived` projects never alarm.
 */
export function deadlineCountdown(
  dueDate: string | null,
  status: ProjectStatus,
): Countdown | null {
  if (!dueDate) return null;
  const terminal = status === "delivered" || status === "archived";
  const ms = Date.parse(dueDate) - Date.now();
  if (!Number.isFinite(ms)) return null;

  if (ms < 0) {
    const label = `${humanize(-ms)} overdue`;
    return terminal
      ? { tone: "good", label: "done", overdue: false }
      : { tone: "bad", label, overdue: true };
  }

  const label = `${humanize(ms)} left`;
  if (terminal) return { tone: "good", label: "done", overdue: false };
  const tone: Countdown["tone"] = ms < 72 * 3600 * 1000 ? "warn" : "good";
  return { tone, label, overdue: false };
}

function humanize(ms: number): string {
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  if (days >= 1) return `${days}d`;
  const hours = Math.floor(totalMin / 60);
  if (hours >= 1) return `${hours}h`;
  const min = Math.max(1, totalMin);
  return `${min}m`;
}

/** Map a Vercel deployment state string → HealthDot status. */
export function vercelHealth(state: string | null): VercelHealth | null {
  if (!state) return null;
  const s = state.toUpperCase();
  if (s === "READY") return "good";
  if (s === "ERROR" || s === "CANCELED") return "bad";
  // BUILDING / QUEUED / INITIALIZING / etc.
  return "warn";
}

export function vercelHealthLabel(state: string | null): string {
  if (!state) return "no deployment";
  const s = state.toUpperCase();
  if (s === "READY") return "Deployment ready";
  if (s === "ERROR") return "Deployment failed";
  if (s === "CANCELED") return "Deployment canceled";
  return `Deploying (${state.toLowerCase()})`;
}
