// Make.com REST client (Lane A + Lane B). Token (Profile → API tab) read at call
// time via lib/secrets. The token is ZONE-BOUND: every call uses the zone base
// URL discovered at verify time and stored in secrets meta as `zone_base_url`
// (e.g. https://eu1.make.com/api/v2). Auth header is `Authorization: Token …`
// (NOT Bearer — design 03 §Make).
//
// 401/403 → AuthError (engine flips auth_status='invalid', stops scheduling).
//
// EXPORTS (agent gateway): makeRetryDlq, makeRunScenario.
// Read helpers (sync engine + verify): makeMe, makeOrganizations, makeListScenarios,
//   makeListDlqs, makeListScenarioLogs, makeDiscoverZone.

import { AuthError, httpJson, requireToken } from "@/lib/connectors/http";
import { getMeta } from "@/lib/secrets";

// Known Make zones, probed in order during verify when no zone is stored yet.
const MAKE_ZONES = ["eu1", "eu2", "us1", "us2"] as const;

interface MakeMeta {
  zone_base_url?: string | null;
  organization_id?: string | number | null;
}

/** Auth header. Make uses `Token`, not `Bearer`. */
function authHeaders(): Record<string, string> {
  return {
    Authorization: `Token ${requireToken("make")}`,
    "Content-Type": "application/json",
  };
}

/**
 * Zone-aware base URL, e.g. https://eu1.make.com/api/v2. Read from secrets meta
 * (set by verify). Throws AuthError if the token has never been zone-resolved —
 * the engine then surfaces "reconnect Make" rather than hammering a wrong host.
 */
function baseUrl(): string {
  const url = getMeta<MakeMeta>("make")?.zone_base_url;
  if (!url) {
    throw new AuthError("make", "make: zone base URL not configured (re-verify the token)");
  }
  return url.replace(/\/$/, "");
}

/** Default organization id captured at verify, for scenario listing. */
function defaultOrgId(): string | null {
  const id = getMeta<MakeMeta>("make")?.organization_id;
  return id == null ? null : String(id);
}

// ===== typed shapes (only fields Ryvlo persists) =====

export interface MakeUser {
  id: number | string;
  name?: string | null;
  email?: string | null;
  [k: string]: unknown;
}

export interface MakeOrganization {
  id: number | string;
  name?: string | null;
  [k: string]: unknown;
}

export interface MakeScenario {
  id: number | string;
  name?: string | null;
  isActive?: boolean | null;
  isPaused?: boolean | null;
  teamId?: number | string | null;
  [k: string]: unknown;
}

export interface MakeScenarioLog {
  // Make execution log row. status is numeric on /logs (1=ok,2=warn,3=error);
  // some shapes also carry a string `status`. We normalise downstream.
  id?: number | string;
  imtId?: string | null; // execution id (string)
  status?: number | string | null;
  type?: string | null;
  operations?: number | null;
  transfer?: number | null;
  duration?: number | null;
  timestamp?: string | null;
  [k: string]: unknown;
}

export interface MakeDlq {
  id: number | string;
  scenarioId?: number | string | null;
  reason?: string | null;
  created?: string | null;
  resolved?: boolean | null;
  retry?: boolean | null;
  attempts?: number | null;
  [k: string]: unknown;
}

interface MakeList<T> {
  [key: string]: T[] | unknown;
}

// ===== verify / discovery =====

/**
 * Probe the known Make zones with the stored token until one authenticates.
 * Returns the working `${zone}.make.com/api/v2` base URL, or null if none did.
 * Used by verifyProvider('make') to populate secrets meta the first time.
 */
export async function makeDiscoverZone(): Promise<string | null> {
  const token = requireToken("make");
  for (const zone of MAKE_ZONES) {
    const base = `https://${zone}.make.com/api/v2`;
    try {
      await httpJson<{ authUser?: unknown }>("make", `${base}/users/me`, {
        headers: { Authorization: `Token ${token}`, "Content-Type": "application/json" },
        timeoutMs: 12_000,
      });
      return base;
    } catch (err) {
      // 401/403 here means wrong-zone or bad token; on a definite auth failure on
      // the FIRST reachable zone we still try the others (a token is only valid on
      // its own zone). Network/HTTP errors → try the next zone too.
      void err;
      continue;
    }
  }
  return null;
}

/** Current user for the given base (verify uses this against a discovered zone). */
export async function makeMe(base?: string): Promise<MakeUser> {
  const url = `${(base ?? baseUrl()).replace(/\/$/, "")}/users/me`;
  const res = await httpJson<{ authUser?: MakeUser } & Record<string, unknown>>("make", url, {
    headers: authHeaders(),
  });
  return (res.authUser ?? (res as unknown as MakeUser));
}

/** List organizations the token can see (verify captures the first org id). */
export async function makeOrganizations(base?: string): Promise<MakeOrganization[]> {
  const url = `${(base ?? baseUrl()).replace(/\/$/, "")}/organizations`;
  const res = await httpJson<MakeList<MakeOrganization>>("make", url, { headers: authHeaders() });
  return (res.organizations as MakeOrganization[]) ?? [];
}

// ===== read path (sync engine) =====

/** Scenarios for an organization (defaults to the verify-captured org id). */
export async function makeListScenarios(organizationId?: string): Promise<MakeScenario[]> {
  const org = organizationId ?? defaultOrgId();
  if (!org) throw new AuthError("make", "make: organization id not configured (re-verify the token)");
  const res = await httpJson<MakeList<MakeScenario>>("make", `${baseUrl()}/scenarios`, {
    headers: authHeaders(),
    query: { organizationId: org },
  });
  return (res.scenarios as MakeScenario[]) ?? [];
}

/**
 * Recent execution logs for a scenario. `status` filters numeric severity on
 * the API (3=error); we fetch unfiltered and classify ourselves so warnings +
 * incompletes are mirrored too.
 */
export async function makeListScenarioLogs(scenarioId: string): Promise<MakeScenarioLog[]> {
  const res = await httpJson<MakeList<MakeScenarioLog>>(
    "make",
    `${baseUrl()}/scenarios/${scenarioId}/logs`,
    { headers: authHeaders(), query: { "pg[limit]": 50 } }
  );
  // The collection key has historically been `scenarioLogs`; accept a couple of
  // shapes defensively.
  return (
    (res.scenarioLogs as MakeScenarioLog[]) ??
    (res.logs as MakeScenarioLog[]) ??
    []
  );
}

/** Incomplete executions (DLQ items) for a scenario. */
export async function makeListDlqs(scenarioId: string): Promise<MakeDlq[]> {
  const res = await httpJson<MakeList<MakeDlq>>("make", `${baseUrl()}/dlqs`, {
    headers: authHeaders(),
    query: { scenarioId },
  });
  return (res.dlqs as MakeDlq[]) ?? [];
}

// ===== write path (gateway-only callers) =====

export interface MakeRetryResult {
  /** The DLQ item id we retried. */
  dlqId: string;
  scenarioId: string;
}

/**
 * Retry the oldest unresolved DLQ item for a scenario (or a specific dlqId).
 * Idempotent enough to be capped at 3/scenario/day in the gateway (re-running a
 * DLQ item just re-processes it). Returns the dlqId acted on.
 *
 * Accepts either a single options object (Lane-B gateway call site) or a plain
 * scenarioId string (contract convenience).
 */
export async function makeRetryDlq(
  args: { scenarioId: string; dlqId?: string } | string
): Promise<MakeRetryResult> {
  const scenarioId = typeof args === "string" ? args : args.scenarioId;
  let dlqId = typeof args === "string" ? undefined : args.dlqId;

  if (!dlqId) {
    const items = await makeListDlqs(scenarioId);
    const pending = items.filter((d) => !d.resolved);
    const pick = pending[0] ?? items[0];
    if (!pick) {
      throw new Error(`No incomplete executions to retry for scenario ${scenarioId}.`);
    }
    dlqId = String(pick.id);
  }

  await httpJson<unknown>("make", `${baseUrl()}/dlqs/${dlqId}/retry`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({}),
  });
  return { dlqId, scenarioId };
}

export interface MakeRunResult {
  scenarioId: string;
  executionId: string | null;
}

/**
 * Run an active scenario on demand. The scenario must be active (the API rejects
 * paused ones). No undo — a run is a fire-and-forget execution.
 */
export async function makeRunScenario(scenarioId: string): Promise<MakeRunResult> {
  const res = await httpJson<{ executionId?: string | null } & Record<string, unknown>>(
    "make",
    `${baseUrl()}/scenarios/${scenarioId}/run`,
    { method: "POST", headers: authHeaders(), body: JSON.stringify({ responsive: false }) }
  );
  return { scenarioId, executionId: res?.executionId ?? null };
}
