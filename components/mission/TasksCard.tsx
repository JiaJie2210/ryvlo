"use client";

/**
 * TASKS — open tasks with a clay checkbox. Design 06 §2.2 + §5 "Task complete":
 * checkbox well fills good, row squishes scaleY(0.96) once, text strikes through
 * 200ms later, then the row fades out. Completing PATCHes /api/tasks/[id] { status:'done' }.
 */

import { useState } from "react";
import { CheckSquare } from "lucide-react";
import clsx from "clsx";
import { ClayCard } from "@/components/ui/Clay";

export interface TaskRow {
  id: string;
  title: string;
  due_at: string | null;
  priority: number;
}

function dueLabel(iso: string | null): { text: string; tone: "soft" | "warn" | "bad" } | null {
  if (!iso) return null;
  const diff = Date.parse(iso) - Date.now();
  const days = Math.floor(diff / 86_400_000);
  if (diff < 0) return { text: "overdue", tone: "bad" };
  if (days === 0) return { text: "today", tone: "warn" };
  if (days === 1) return { text: "tomorrow", tone: "soft" };
  if (days < 7) return { text: `${days}d`, tone: "soft" };
  return {
    text: new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    tone: "soft",
  };
}

const DUE_CLS = {
  soft: "bg-clay-3 text-ink-soft",
  warn: "bg-warn-soft text-warn-deep",
  bad: "bg-bad-soft text-bad-deep",
} as const;

function TaskItem({ task, onDone }: { task: TaskRow; onDone: (id: string) => void }) {
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const due = dueLabel(task.due_at);

  async function complete() {
    if (checked) return;
    setConfirming(false);
    setChecked(true); // fills good + squishes
    setTimeout(() => setLeaving(true), 220); // strike + collapse
    try {
      await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "done" }),
      });
    } catch {
      /* optimistic — the list re-reads on next navigation */
    }
    setTimeout(() => onDone(task.id), 480);
  }

  return (
    <li
      className={clsx(
        "flex items-center gap-3 overflow-hidden transition-all duration-300 ease-out",
        leaving ? "max-h-0 opacity-0" : "max-h-16 opacity-100 py-2",
        checked && "[transform:scaleY(0.96)]",
      )}
    >
      <button
        type="button"
        aria-label={
          checked
            ? `${task.title} done`
            : confirming
              ? `Confirm ${task.title} done`
              : `Complete ${task.title}`
        }
        aria-pressed={checked}
        onClick={() => {
          if (!checked) setConfirming((c) => !c);
        }}
        className={clsx(
          "clay-pressable flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] transition-colors duration-200",
          checked
            ? "bg-good text-white"
            : confirming
              ? "bg-good-soft text-good-deep shadow-clay-well"
              : "bg-bg-deep shadow-clay-well text-transparent",
        )}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M5 12l5 5L20 6"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <span
        className={clsx(
          "min-w-0 flex-1 truncate font-sans text-[14px] text-ink transition-all duration-200",
          checked && "text-ink-faint line-through",
        )}
      >
        {task.title}
      </span>
      {confirming && !checked ? (
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="font-sans text-[12px] text-ink-soft">Done?</span>
          <button
            type="button"
            onClick={complete}
            className="clay-pressable rounded-full bg-good px-2.5 py-1 font-display text-[11px] font-extrabold text-white"
          >
            Yes
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="rounded-full bg-clay-3 px-2.5 py-1 font-sans text-[11px] font-semibold text-ink-soft"
          >
            Cancel
          </button>
        </span>
      ) : (
        due &&
        !checked && (
          <span
            className={clsx(
              "shrink-0 rounded-full px-2 py-0.5 font-display text-[11px] font-extrabold",
              DUE_CLS[due.tone],
            )}
          >
            {due.text}
          </span>
        )
      )}
    </li>
  );
}

export function TasksCard({ tasks }: { tasks: TaskRow[] }) {
  const [done, setDone] = useState<Set<string>>(new Set());
  const visible = tasks.filter((t) => !done.has(t.id));
  const allCleared = visible.length === 0 && tasks.length > 0;

  return (
    <ClayCard icon={CheckSquare} tint="ryvlo" title="Tasks" className="h-full">
      {tasks.length === 0 ? (
        <p className="font-sans text-[14px] text-ink-soft">Nothing on your plate. Nice.</p>
      ) : allCleared ? (
        <p className="font-sans text-[14px] text-good-deep">All clear — every task done.</p>
      ) : (
        <ul className="flex flex-col">
          {visible.map((t) => (
            <TaskItem
              key={t.id}
              task={t}
              onDone={(id) => setDone((prev) => new Set(prev).add(id))}
            />
          ))}
        </ul>
      )}
    </ClayCard>
  );
}
