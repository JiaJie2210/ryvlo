// Sentry source sync. Cursor = ISO lastSeen floor; we fetch org issues with
// lastSeen newer than the cursor (defaulting to 14 days back on first run). One
// transaction: upserts + sentry_new diff alert (only for issues not previously
// mirrored). org slug comes from secrets meta (auto-discovered at verify).

import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { raiseAlert } from "@/lib/db/queries";
import { getMeta } from "@/lib/secrets";
import { AuthError } from "@/lib/connectors/http";
import type { SyncState } from "@/lib/db/types";
import type { SyncResult } from "@/lib/sync/engine";
import { sentryListIssuesSince, type SentryIssue } from "@/lib/connectors/sentry";

interface SentryMeta {
  org_slug?: string | null;
}

export async function syncSentry(state: SyncState): Promise<SyncResult> {
  // ---- network only ----
  const orgSlug = getMeta<SentryMeta>("sentry")?.org_slug;
  if (!orgSlug) throw new AuthError("sentry", "sentry: org slug not configured (re-verify token)");

  const floor = state.cursor ?? new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  const issues = await sentryListIssuesSince(orgSlug, floor);

  // ---- one synchronous transaction ----
  const syncedAt = nowIso();
  let changed = 0;
  let maxLastSeen = floor;
  const tx = db.transaction(() => {
    for (const issue of issues) {
      changed += upsertIssue(issue, syncedAt);
      if (issue.lastSeen && issue.lastSeen > maxLastSeen) maxLastSeen = issue.lastSeen;
    }
  });
  tx();

  return { cursor: maxLastSeen, changed };
}

function toCount(c: SentryIssue["count"]): number | null {
  if (c === null || c === undefined) return null;
  const n = typeof c === "string" ? parseInt(c, 10) : c;
  return Number.isFinite(n) ? n : null;
}

function upsertIssue(issue: SentryIssue, syncedAt: string): number {
  const exists = db
    .prepare("SELECT sentry_id FROM error_issues WHERE sentry_id = ?")
    .get(issue.id) as { sentry_id: string } | undefined;

  const slug = issue.project?.slug ?? null;

  db.prepare(
    `INSERT INTO error_issues
       (sentry_id, project_slug, title, culprit, level, status, event_count, user_count,
        first_seen, last_seen, permalink, raw_json, synced_at)
     VALUES (@sentry_id, @project_slug, @title, @culprit, @level, @status, @event_count, @user_count,
        @first_seen, @last_seen, @permalink, @raw_json, @synced_at)
     ON CONFLICT(sentry_id) DO UPDATE SET
        project_slug=excluded.project_slug, title=excluded.title, culprit=excluded.culprit,
        level=excluded.level, status=excluded.status, event_count=excluded.event_count,
        user_count=excluded.user_count, first_seen=excluded.first_seen, last_seen=excluded.last_seen,
        permalink=excluded.permalink, raw_json=excluded.raw_json, synced_at=excluded.synced_at`
  ).run({
    sentry_id: issue.id,
    project_slug: slug,
    title: issue.title ?? null,
    culprit: issue.culprit ?? null,
    level: issue.level ?? null,
    status: issue.status ?? null,
    event_count: toCount(issue.count),
    user_count: issue.userCount ?? null,
    first_seen: issue.firstSeen ?? null,
    last_seen: issue.lastSeen ?? null,
    permalink: issue.permalink ?? null,
    raw_json: JSON.stringify(issue),
    synced_at: syncedAt,
  });

  // diff alert: a brand-new unresolved issue we hadn't mirrored before
  if (!exists && issue.status === "unresolved") {
    raiseAlert(
      "sentry_new",
      issue.level === "fatal" || issue.level === "error" ? "warn" : "info",
      `New Sentry issue: ${issue.title ?? issue.id}`,
      slug ? `in ${slug}` : undefined,
      "error_issues",
      issue.id,
    );
  }
  return 1;
}
