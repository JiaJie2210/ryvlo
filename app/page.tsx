// Mission Control — Design 06 §2.2. Server component: reads SQLite directly via
// todayOverview() (no HTTP hop) and hands plain data to client islands for the
// interactive bits (greeting clock, task checkboxes, money/ops polling, undo).

import { db } from "@/lib/db";
import { todayOverview } from "@/lib/db/queries";
import { dayBoundsUtc } from "@/lib/time";
import type { Meeting, Task, Note } from "@/lib/db/types";
import type { ActivityRowData } from "@/components/activity/ActivityRow";
import type { TodayMeeting } from "@/components/mission/TodayCard";
import type { TaskRow } from "@/components/mission/TasksCard";
import type { BriefData } from "@/components/mission/BriefHero";

import { Greeting } from "@/components/mission/Greeting";
import { AgentStatusChip } from "@/components/mission/AgentStatusChip";
import { TodayCard } from "@/components/mission/TodayCard";
import { TasksCard } from "@/components/mission/TasksCard";
import { MoneySnapshotCard } from "@/components/mission/MoneySnapshotCard";
import { OpsHealthCard } from "@/components/mission/OpsHealthCard";
import { ActivityPreview } from "@/components/mission/ActivityPreview";
import { BriefHero } from "@/components/mission/BriefHero";
import { UnlinkedWell } from "@/components/mission/UnlinkedWell";
import { RunBriefButton } from "@/components/mission/RunBriefButton";
import { MissionEmpty } from "@/components/mission/MissionEmpty";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CountRow {
  n: number;
}

/** True only on a truly fresh boot: no clients AND no secrets → route to /setup. */
function isFreshBoot(): boolean {
  const clients = db
    .prepare("SELECT COUNT(*) AS n FROM clients WHERE deleted_at IS NULL")
    .get() as CountRow;
  const secrets = db.prepare("SELECT COUNT(*) AS n FROM secrets").get() as CountRow;
  return clients.n === 0 && secrets.n === 0;
}

/** Most recent brief note created during the local day, if any. */
function latestBriefToday(): BriefData | null {
  const { startUtc, endUtc } = dayBoundsUtc();
  const row = db
    .prepare(
      `SELECT id, title, body_md, created_at FROM notes
       WHERE kind = 'brief' AND deleted_at IS NULL
         AND created_at >= ? AND created_at < ?
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(startUtc, endUtc) as Pick<Note, "id" | "title" | "body_md" | "created_at"> | undefined;
  return row ?? null;
}

/** Count of agent_actions in the local day — drives the status chip. */
function actionsTodayCount(): number {
  const { startUtc, endUtc } = dayBoundsUtc();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM agent_actions
       WHERE created_at >= ? AND created_at < ?
         AND status IN ('pending','success','dry_run')`,
    )
    .get(startUtc, endUtc) as CountRow;
  return row.n;
}

export default function MissionControl() {
  if (isFreshBoot()) {
    return <MissionEmpty />;
  }

  const overview = todayOverview();
  const meetings = overview.meetings as Meeting[];
  const tasks = overview.tasks as Task[];
  const recent = overview.recentActions as ActivityRowData[];
  const brief = latestBriefToday();
  const actionsToday = actionsTodayCount();

  const todayMeetings: TodayMeeting[] = meetings.map((m) => ({
    calendly_uri: m.calendly_uri,
    name: m.name,
    start_time: m.start_time,
    end_time: m.end_time,
    invitee_name: m.invitee_name,
    invitee_email: m.invitee_email,
  }));

  const taskRows: TaskRow[] = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    due_at: t.due_at,
    priority: t.priority,
  }));

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-5">
      {/* Row 1 — greeting + status chip + dev run button (flat, no card) */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <Greeting />
        <div className="flex flex-wrap items-center gap-3">
          <AgentStatusChip actionsToday={actionsToday} />
          <RunBriefButton />
        </div>
      </header>

      {/* Latest brief hero — only when a brief landed today */}
      {brief && <BriefHero brief={brief} />}

      {/* Unlinked items well — only when there are unlinked mirrors */}
      <UnlinkedWell initialCount={overview.unlinkedCount} />

      {/* Top row: TODAY · TASKS · MONEY (span 4 each) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <TodayCard meetings={todayMeetings} />
        <TasksCard tasks={taskRows} />
        <MoneySnapshotCard fallbackOutstandingCents={overview.outstandingCents} />
      </div>

      {/* Bottom row: OPS HEALTH · RYVLO ACTIVITY (span 6 each) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <OpsHealthCard />
        <ActivityPreview rows={recent} />
      </div>
    </div>
  );
}
