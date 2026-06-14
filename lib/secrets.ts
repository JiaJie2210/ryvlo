// Token store + redaction. HARD RULES (CLAUDE.md #6):
// - tokens live ONLY here (SQLite `secrets`), read at call time
// - no agent tool may read the secrets table
// - redact() is applied by every writer of transcripts, audit rows, sync errors

import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import type { Provider, Secret } from "@/lib/db/types";

export function getSecret(provider: Provider): Secret | undefined {
  return db.prepare("SELECT * FROM secrets WHERE provider = ?").get(provider) as
    | Secret
    | undefined;
}

export function getToken(provider: Provider): string | null {
  const s = getSecret(provider);
  return s && s.status === "ok" ? s.token : null;
}

export function setSecret(provider: Provider, token: string, metaJson?: string): void {
  db.prepare(
    `INSERT INTO secrets (provider, token, meta_json, status, created_at, last_verified_at)
     VALUES (?, ?, ?, 'ok', ?, NULL)
     ON CONFLICT(provider) DO UPDATE SET token=excluded.token, meta_json=COALESCE(excluded.meta_json, meta_json), status='ok'`
  ).run(provider, token, metaJson ?? null, nowIso());
}

export function markVerified(provider: Provider, metaJson?: string): void {
  db.prepare(
    "UPDATE secrets SET last_verified_at = ?, status = 'ok', meta_json = COALESCE(?, meta_json) WHERE provider = ?"
  ).run(nowIso(), metaJson ?? null, provider);
}

export function markInvalid(provider: Provider): void {
  db.prepare("UPDATE secrets SET status = 'invalid' WHERE provider = ?").run(provider);
}

export function getMeta<T = Record<string, unknown>>(provider: Provider): T | null {
  const s = getSecret(provider);
  if (!s?.meta_json) return null;
  try {
    return JSON.parse(s.meta_json) as T;
  } catch {
    return null;
  }
}

/** Status for the UI — NEVER returns tokens. */
export function secretsStatus(): Array<{
  provider: string;
  configured: boolean;
  last4: string | null;
  status: string | null;
  last_verified_at: string | null;
}> {
  const rows = db
    .prepare("SELECT provider, token, status, last_verified_at FROM secrets")
    .all() as Secret[];
  return rows.map((r) => ({
    provider: r.provider,
    configured: true,
    last4: r.token.slice(-4),
    status: r.status,
    last_verified_at: r.last_verified_at,
  }));
}

/** Replace any stored token occurring in `s` with •••last4. Cheap enough to call on every log write. */
export function redact(s: string): string {
  if (!s) return s;
  let out = s;
  const rows = db.prepare("SELECT token FROM secrets").all() as Array<{ token: string }>;
  for (const { token } of rows) {
    if (token && token.length >= 8 && out.includes(token)) {
      out = out.split(token).join(`•••${token.slice(-4)}`);
    }
  }
  const oauth = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  if (oauth && out.includes(oauth)) out = out.split(oauth).join("•••oauth");
  return out;
}
