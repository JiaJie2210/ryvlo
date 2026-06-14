// Vercel REST client (Lane A). Bearer PAT read at call time via lib/secrets.
// 401/403 → AuthError. Read path lists deployments since a timestamp cursor.
// Redeploy is Phase 2 — stubbed but exported so the gateway can import it now.
//
// EXPORTS (agent gateway): vercelRedeploy (Phase 2 stub).
// Read helpers (sync engine): vercelListDeploymentsSince, vercelUser, vercelTeams.

import { httpJson, requireToken } from "@/lib/connectors/http";

const BASE = "https://api.vercel.com";

function authHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${requireToken("vercel")}` };
}

/** Vercel scopes most calls by team; teamId stored in secrets meta after verify. */
function teamQuery(): Record<string, string | undefined> {
  return {}; // teamId injected by callers from secrets meta when present
}

// ===== typed shapes =====

export interface VercelDeployment {
  uid: string;
  name: string | null; // project name
  url: string | null;
  state?: string | null; // READY|ERROR|BUILDING|QUEUED|CANCELED
  readyState?: string | null; // older field name
  created: number; // unix ms
  ready?: number | null;
  projectId?: string | null;
  meta?: {
    githubCommitMessage?: string;
    githubCommitRef?: string;
    gitCommitMessage?: string;
    gitCommitRef?: string;
    [k: string]: unknown;
  } | null;
  [k: string]: unknown;
}

interface VercelDeploymentsResponse {
  deployments: VercelDeployment[];
  pagination?: { next: number | null } | null;
}

export interface VercelUser {
  user: { id: string; username: string; email: string; name?: string | null };
}

export interface VercelTeam {
  id: string;
  slug: string;
  name: string;
}

// ===== read path =====

/**
 * Deployments created strictly after `sinceMs` (unix ms), newest-first per the
 * API. Pass teamId (from secrets meta) when the token is team-scoped.
 */
export async function vercelListDeploymentsSince(
  sinceMs: number,
  teamId?: string
): Promise<VercelDeployment[]> {
  const out: VercelDeployment[] = [];
  let until: number | undefined = undefined;
  for (let page = 0; page < 5; page++) {
    const res: VercelDeploymentsResponse = await httpJson<VercelDeploymentsResponse>(
      "vercel",
      `${BASE}/v6/deployments`,
      {
        headers: authHeaders(),
        query: { limit: 100, since: sinceMs, until, teamId, ...teamQuery() },
      }
    );
    out.push(...res.deployments);
    const next = res.pagination?.next;
    if (!next || res.deployments.length === 0) break;
    until = next;
  }
  return out;
}

// ===== verify (cheap authed GET) =====

export async function vercelUser(): Promise<VercelUser> {
  return httpJson<VercelUser>("vercel", `${BASE}/v2/user`, { headers: authHeaders() });
}

export async function vercelTeams(): Promise<VercelTeam[]> {
  const res = await httpJson<{ teams: VercelTeam[] }>("vercel", `${BASE}/v2/teams`, {
    headers: authHeaders(),
    query: { limit: 100 },
  });
  return res.teams ?? [];
}

// ===== write path (Phase 2 — stub) =====

/**
 * Redeploy an existing deployment. Phase 2 (design 07 finding 12: the promote
 * endpoint needs verification). Stubbed so the gateway can import it now.
 */
export async function vercelRedeploy(deploymentId: string): Promise<never> {
  void deploymentId;
  throw new Error("vercel_redeploy is Phase 2 — not implemented");
}
