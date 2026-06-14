"use client";

// Settings → Ryvlo & guardrails. The control room for the full-auto agent:
//   - kill switch echo (read/write via AgentContext)
//   - dry-run toggle + "Go live" + days-since dry_run_started_at
//   - per-action enable toggle + max_per_day stepper + max_amount (money only)
//        via GET/PATCH /api/settings/policies
//   - monthly budget + chat/brief model selects via PATCH /api/settings {key,value}
// Optimistic local state; every change is a fire-and-forget PATCH.

import { useState } from "react";
import { ShieldCheck, Power } from "lucide-react";
import { Section } from "./Section";
import { Stepper } from "./Stepper";
import { ClayToggle, ClayButton } from "@/components/ui/Clay";
import { useAgent } from "@/components/agent/AgentContext";
import type { ActionPolicy, ActionType } from "@/lib/db/types";

const ACTION_LABEL: Record<ActionType, string> = {
  gmail_create_draft: "Draft emails",
  gmail_send_email: "Send emails",
  stripe_create_payment_link: "Create payment links",
  stripe_send_invoice: "Send invoices",
  stripe_refund_prep: "Prepare refunds",
  calendly_single_use_link: "Booking links",
  make_retry_dlq: "Re-run failed scenarios",
  vercel_redeploy: "Redeploy sites",
  sentry_ack_issue: "Acknowledge errors",
  local_create: "Create records (tasks, deals…)",
  local_update: "Update records",
};

function patchSetting(key: string, value: string) {
  return fetch("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value }),
  });
}

function patchPolicy(actionType: ActionType, patch: Partial<ActionPolicy>) {
  return fetch("/api/settings/policies", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action_type: actionType, ...patch }),
  });
}

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86_400_000);
}

export interface GuardrailsSectionProps {
  policies: ActionPolicy[];
  monthlyBudgetUsd: number;
  chatModel: string;
  briefModel: string;
  dryRunStartedAt: string | null;
}

export function GuardrailsSection({
  policies,
  monthlyBudgetUsd,
  chatModel,
  briefModel,
  dryRunStartedAt,
}: GuardrailsSectionProps) {
  const { killSwitch, dryRun, toggleKill } = useAgent();

  const [rows, setRows] = useState<ActionPolicy[]>(policies);
  const [budget, setBudget] = useState(monthlyBudgetUsd);
  const [chat, setChat] = useState(chatModel);
  const [brief, setBrief] = useState(briefModel);
  const [goingLive, setGoingLive] = useState(false);

  const dryDays = daysSince(dryRunStartedAt);

  function updateRow(actionType: ActionType, patch: Partial<ActionPolicy>) {
    setRows((prev) =>
      prev.map((r) => (r.action_type === actionType ? { ...r, ...patch } : r)),
    );
    void patchPolicy(actionType, patch);
  }

  async function goLive() {
    if (goingLive) return;
    setGoingLive(true);
    try {
      await patchSetting("dry_run", "off");
    } finally {
      // page server-reads dryRun via AgentContext poll; reload local hint
      setGoingLive(false);
      window.location.reload();
    }
  }

  return (
    <Section
      title="Ryvlo & guardrails"
      description="What Ryvlo may do on its own, and the ceilings it can never cross."
      icon={ShieldCheck}
      tint="ryvlo"
    >
      {/* Kill switch echo */}
      <div className="mb-4 flex items-center justify-between rounded-[16px] bg-bg-deep px-4 py-3 shadow-clay-well">
        <div className="flex items-center gap-2">
          <Power size={16} strokeWidth={2.5} className={killSwitch ? "text-bad-deep" : "text-good-deep"} />
          <span className="font-sans text-[14px] text-ink">
            {killSwitch ? "Ryvlo is OFF — all actions paused" : "Ryvlo is ON — acting within these limits"}
          </span>
        </div>
        <ClayToggle
          checked={!killSwitch}
          ariaLabel="Ryvlo agent on or off (kill switch)"
          onChange={() => toggleKill()}
        />
      </div>

      {/* Dry-run */}
      <div className="mb-5 flex items-center justify-between gap-3 rounded-[16px] bg-bg-deep px-4 py-3 shadow-clay-well">
        <div className="flex flex-col">
          <span className="font-sans text-[14px] text-ink">
            Dry-run {dryRun ? "on" : "off"}
          </span>
          <span className="font-sans text-[12px] text-ink-faint">
            {dryRun
              ? `Actions are simulated, never executed${dryDays !== null ? ` · ${dryDays}d in dry-run` : ""}.`
              : "Live — Ryvlo executes real actions within its caps."}
          </span>
        </div>
        {dryRun && (
          <ClayButton tone="ryvlo" size="sm" onClick={goLive} disabled={goingLive}>
            {goingLive ? "Going live…" : "Go live"}
          </ClayButton>
        )}
      </div>

      {/* Per-action policies */}
      <div className="mb-2 font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
        Allowed actions
      </div>
      <div className="flex flex-col divide-y divide-clay-2">
        {rows.map((p) => {
          const isMoney = p.max_amount_cents !== null;
          return (
            <div key={p.action_type} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-[160px] flex-1">
                <ClayToggle
                  label={ACTION_LABEL[p.action_type] ?? p.action_type}
                  checked={p.enabled === 1}
                  onChange={(next) => updateRow(p.action_type, { enabled: next ? 1 : 0 })}
                />
              </div>
              <label className="flex items-center gap-2">
                <span className="font-sans text-[12px] text-ink-soft">max/day</span>
                <Stepper
                  value={p.max_per_day}
                  min={0}
                  max={500}
                  onChange={(n) => updateRow(p.action_type, { max_per_day: n })}
                  disabled={p.enabled !== 1}
                />
              </label>
              {isMoney && (
                <label className="flex items-center gap-2">
                  <span className="font-sans text-[12px] text-ink-soft">max $</span>
                  <Stepper
                    value={Math.round((p.max_amount_cents ?? 0) / 100)}
                    min={0}
                    max={100000}
                    step={100}
                    onChange={(dollars) =>
                      updateRow(p.action_type, { max_amount_cents: dollars * 100 })
                    }
                    disabled={p.enabled !== 1}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>

      {/* Budget + models */}
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5">
          <span className="font-sans text-[12px] text-ink-soft">Monthly budget (USD)</span>
          <Stepper
            value={budget}
            min={0}
            max={5000}
            step={5}
            onChange={(n) => {
              setBudget(n);
              void patchSetting("monthly_budget_usd", String(n));
            }}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-sans text-[12px] text-ink-soft">Chat model</span>
          <ModelSelect
            value={chat}
            onChange={(v) => {
              setChat(v);
              void patchSetting("chat_model", v);
            }}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-sans text-[12px] text-ink-soft">Brief model</span>
          <ModelSelect
            value={brief}
            onChange={(v) => {
              setBrief(v);
              void patchSetting("brief_model", v);
            }}
          />
        </label>
      </div>
    </Section>
  );
}

function ModelSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-11 w-full rounded-[16px] bg-bg-deep px-3 font-sans text-[14px] text-ink shadow-clay-well focus:outline-none focus:ring-[3px] focus:ring-ryvlo-500/35"
    >
      <option value="haiku">Haiku — fastest, cheapest</option>
      <option value="sonnet">Sonnet — balanced</option>
      <option value="opus">Opus — deepest</option>
    </select>
  );
}
