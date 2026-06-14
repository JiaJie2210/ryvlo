// Vercel REST client (Lane A + Lane B). Bearer PAT read at call time via
// lib/secrets. 401/403 → AuthError. Read path lists deployments since a timestamp
// cursor.
//
// Write path (Phase 2, design 07 finding 12): redeploy = POST /v13/deployments
// with {deploymentId, name} (clones an existing deployment). The undo is an
// INSTANT ROLLBACK to the deployment that was in production BEFORE the redeploy —
// captured up front via vercelGetProductionDeployment() and replayed through
// vercelRollback() (POST /v1/projects/{id}/rollback/{deploymentId}). Creating a
// new deployment is NOT a clean undo, which is exactly the trap finding 12 calls
// out; promoting the prior deployment is.
//
// EXPORTS (agent gateway): vercelRedeploy, vercelRollback, vercelGetDeployment,
//   vercelGetProductionDeployment.
// Read helpers (sync engine): vercelListDeploymentsSince, vercelUser, vercelTeams.

import { httpJson, requireToken } from "@/lib/connectors/http";
import { getMeta } from "@/lib/secrets";

const BASE = "https://api.vercel.com";

function authHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${requireToken("vercel")}` };
}

/** Vercel scopes most calls by team; teamId stored in secrets meta after verify. */
function teamQuery(): Record<string, string | undefined> {
  return {}; // teamId injected by callers from secrets meta when present
}

interface VercelMeta {
  team_id?: string | null;
}

/** team id captured at verify; appended to write calls so team-scoped tokens work. */
function metaTeamId(): string | undefined {
  return getMeta<VercelMeta>("vercel")?.team_id ?? undefined;
}

function jsonHeaders(): Record<string, string> {
  return { ...authHeaders(), "Content-Type": "application/json" };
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

// ===== single-deployment + project reads (gateway pre-capture) =====

/** One deployment by id (the source of a redeploy; gives us name + project). */
export async function vercelGetDeployment(deploymentId: string): Promise<VercelDeployment> {
  const res = await httpJson<VercelDeployment>(
    "vercel",
    `${BASE}/v13/deployments/${deploymentId}`,
    { headers: authHeaders(), query: { teamId: metaTeamId() } }
  );
  return res;
}

export interface VercelProductionDeployment {
  id: string;
  url: string | null;
  readyState: string | null;
}

interface VercelProject {
  id: string;
  name: string;
  targets?: {
    production?: { id?: string | null; url?: string | null; readyState?: string | null } | null;
  } | null;
}

/**
 * The deployment currently serving production for a project — captured BEFORE a
 * redeploy so the undo can roll back to exactly it (finding 12). Returns null if
 * the project has no production deployment yet (then there's nothing to roll back
 * to and the action records undo='none').
 */
export async function vercelGetProductionDeployment(
  projectIdOrName: string
): Promise<VercelProductionDeployment | null> {
  const proj = await httpJson<VercelProject>(
    "vercel",
    `${BASE}/v9/projects/${encodeURIComponent(projectIdOrName)}`,
    { headers: authHeaders(), query: { teamId: metaTeamId() } }
  );
  const prod = proj.targets?.production;
  if (!prod?.id) return null;
  return { id: prod.id, url: prod.url ?? null, readyState: prod.readyState ?? null };
}

// ===== write path (gateway-only callers) =====

export interface VercelRedeployResult {
  /** The NEW deployment created by the redeploy. */
  id: string;
  url: string | null;
  /** The deployment that was in production before this redeploy (for undo). */
  previousDeploymentId: string | null;
}

/**
 * Redeploy an existing deployment by cloning it (POST /v13/deployments with
 * {deploymentId, name}). `projectIdOrName` is required so the gateway can capture
 * the current production deployment first and thread it into the undo descriptor.
 * `name` defaults to the source deployment's project name.
 */
export async function vercelRedeploy(args: {
  deploymentId: string;
  projectIdOrName: string;
  name?: string;
  previousDeploymentId?: string | null;
}): Promise<VercelRedeployResult> {
  const name = args.name ?? (await vercelGetDeployment(args.deploymentId)).name ?? args.projectIdOrName;
  const res = await httpJson<{ id?: string; url?: string | null }>(
    "vercel",
    `${BASE}/v13/deployments`,
    {
      method: "POST",
      headers: jsonHeaders(),
      query: { teamId: metaTeamId() },
      body: JSON.stringify({ deploymentId: args.deploymentId, name, target: "production" }),
    }
  );
  return {
    id: res.id ?? "",
    url: res.url ?? null,
    previousDeploymentId: args.previousDeploymentId ?? null,
  };
}

/**
 * Instant rollback: promote `deploymentId` back to production for a project
 * (POST /v1/projects/{projectId}/rollback/{deploymentId}). This is the verified-
 * clean undo for a redeploy — it routes production traffic back to the prior
 * deployment without creating anything new.
 */
export async function vercelRollback(projectId: string, deploymentId: string): Promise<void> {
  await httpJson<unknown>(
    "vercel",
    `${BASE}/v1/projects/${encodeURIComponent(projectId)}/rollback/${encodeURIComponent(deploymentId)}`,
    { method: "POST", headers: jsonHeaders(), query: { teamId: metaTeamId() }, body: JSON.stringify({}) }
  );
}
