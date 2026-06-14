// POST /api/settings/secrets  body { provider, token }
//   Onboarding paste-token flow (completeness critique #3 — SQLite secrets store,
//   no env file, no restart). Steps:
//     1. setSecret(provider, token)              — store, status 'ok'
//     2. verifyProvider(provider)                — one cheap authed GET
//     3a. ok  → markVerified(provider, meta) + enable the sync_state row
//               (enabled=1, auth_status='ok', next_due_at=now) so the engine
//               picks it up on the next tick, and return 200 + discovered meta.
//     3b. bad → markInvalid(provider) + flip sync_state auth_status='invalid'
//               and return 400 with the verify error (token is NOT echoed).
//   Tokens never appear in the response (CLAUDE.md #6).

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { setSecret, markVerified, markInvalid } from "@/lib/secrets";
import { verifyProvider } from "@/lib/connectors/verify";
import type { Provider } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROVIDERS: Provider[] = [
  "stripe",
  "calendly",
  "vercel",
  "sentry",
  "gmail",
  "make",
  "supabase",
  "apollo",
  "posthog",
  "cloudflare",
];

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const provider = typeof body.provider === "string" ? body.provider : "";
  if (!PROVIDERS.includes(provider as Provider)) {
    return NextResponse.json({ error: "unknown provider" }, { status: 400 });
  }
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) return NextResponse.json({ error: "token is required" }, { status: 400 });

  // 1. store the token (status 'ok' so verifyProvider's connector can read it)
  setSecret(provider as Provider, token);

  // 2. verify with a cheap authed GET (never throws)
  const result = await verifyProvider(provider as Provider);

  const metaJson = result.meta ? JSON.stringify(result.meta) : undefined;

  if (!result.ok) {
    markInvalid(provider as Provider);
    db.prepare(
      "UPDATE sync_state SET auth_status = 'invalid', last_error = ? WHERE source = ?"
    ).run(result.error ?? "verification failed", provider);
    return NextResponse.json(
      { ok: false, provider, verified: false, error: result.error ?? "verification failed" },
      { status: 400 }
    );
  }

  // 3. verified — persist meta + enable the sync source for the engine
  markVerified(provider as Provider, metaJson);
  const now = nowIso();
  db.prepare(
    `UPDATE sync_state
        SET enabled = 1, auth_status = 'ok', next_due_at = ?, last_error = NULL,
            consecutive_failures = 0
      WHERE source = ?`
  ).run(now, provider);

  return NextResponse.json({ ok: true, provider, verified: true, meta: result.meta ?? null });
}
