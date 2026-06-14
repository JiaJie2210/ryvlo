// Sentry REST client (Lane A). User Auth Token read at call time via secrets.
// 401/403 → AuthError. Read path lists org-level issues sorted by last_seen
// (the project endpoint is deprecated, design 03 §Sentry). Cursor pagination is
// via the Link header. Write path resolves/unresolves an issue (sentry_ack +
// undo).
//
// EXPORTS (agent gateway): sentryResolveIssue, sentryUnresolveIssue.
// Read helpers (sync engine): sentryListIssuesSince, sentryOrganizations.

import { httpRequest, requireToken } from "@/lib/connectors/http";
import { getMeta } from "@/lib/secrets";

const BASE = "https://sentry.io";

/**
 * Resolve (orgSlug, id) from the write-fn arg pair. Supports both call shapes:
 *   sentryResolveIssue(orgSlug, id)  — Lane-A contract signature
 *   sentryResolveIssue(id)           — Lane-B gateway call site (slug from meta)
 */
function resolveOrgAndId(a: string, b?: string): { orgSlug: string; id: string } {
  if (b !== undefined) return { orgSlug: a, id: b };
  const slug = getMeta<{ org_slug?: string | null }>("sentry")?.org_slug;
  if (!slug) {
    throw new Error("sentry: org slug not configured (re-verify the token) and none was passed");
  }
  return { orgSlug: slug, id: a };
}

function authHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${requireToken("sentry")}`,
    "Content-Type": "application/json",
  };
}

// ===== typed shapes =====

export interface SentryOrganization {
  id: string;
  slug: string;
  name: string;
}

export interface SentryIssue {
  id: string;
  title: string | null;
  culprit: string | null;
  level: string | null;
  status: string | null; // unresolved|resolved|ignored
  count: string | number | null; // event count (string in API)
  userCount: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
  permalink: string | null;
  project?: { slug?: string | null } | null;
  [k: string]: unknown;
}

/** Parse the RFC5988 Link header for the next cursor when results=true. */
function nextCursor(link: string | null): string | null {
  if (!link) return null;
  // ...; rel="next"; results="true"; cursor="0:100:0"
  const parts = link.split(",");
  for (const p of parts) {
    if (/rel="next"/.test(p) && /results="true"/.test(p)) {
      const m = p.match(/cursor="([^"]+)"/);
      if (m) return m[1];
    }
  }
  return null;
}

// ===== read path =====

/**
 * Org issues with lastSeen newer than the cursor timestamp, oldest-first so the
 * cursor advances monotonically. Sentry's `query` supports `lastSeen:>ISO`.
 * Includes resolved/ignored (no is:unresolved filter) so status changes diff in.
 */
export async function sentryListIssuesSince(
  orgSlug: string,
  sinceIso: string
): Promise<SentryIssue[]> {
  const out: SentryIssue[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const { data, headers } = await httpRequest<SentryIssue[]>(
      "sentry",
      `${BASE}/api/0/organizations/${orgSlug}/issues/`,
      {
        headers: authHeaders(),
        query: {
          query: `lastSeen:>${sinceIso}`,
          sort: "date",
          statsPeriod: "",
          limit: 100,
          cursor: cursor ?? undefined,
        },
      }
    );
    out.push(...data);
    cursor = nextCursor(headers.get("link"));
    if (!cursor || data.length === 0) break;
  }
  // API returns newest-first; reverse to oldest-first for monotonic cursor.
  out.reverse();
  return out;
}

// ===== verify (cheap authed GET) =====

export async function sentryOrganizations(): Promise<SentryOrganization[]> {
  const { data } = await httpRequest<SentryOrganization[]>(
    "sentry",
    `${BASE}/api/0/organizations/`,
    { headers: authHeaders() }
  );
  return data;
}

// ===== write path (gateway-only callers) =====

export async function sentryResolveIssue(orgSlug: string, id: string): Promise<SentryIssue>;
export async function sentryResolveIssue(id: string): Promise<SentryIssue>;
export async function sentryResolveIssue(a: string, b?: string): Promise<SentryIssue> {
  const { orgSlug, id } = resolveOrgAndId(a, b);
  const { data } = await httpRequest<SentryIssue>(
    "sentry",
    `${BASE}/api/0/organizations/${orgSlug}/issues/${id}/`,
    { method: "PUT", headers: authHeaders(), body: JSON.stringify({ status: "resolved" }) }
  );
  return data;
}

/** Undo for sentry_ack (hard rule #9 — verified clean). */
export async function sentryUnresolveIssue(orgSlug: string, id: string): Promise<SentryIssue>;
export async function sentryUnresolveIssue(id: string): Promise<SentryIssue>;
export async function sentryUnresolveIssue(a: string, b?: string): Promise<SentryIssue> {
  const { orgSlug, id } = resolveOrgAndId(a, b);
  const { data } = await httpRequest<SentryIssue>(
    "sentry",
    `${BASE}/api/0/organizations/${orgSlug}/issues/${id}/`,
    { method: "PUT", headers: authHeaders(), body: JSON.stringify({ status: "unresolved" }) }
  );
  return data;
}
