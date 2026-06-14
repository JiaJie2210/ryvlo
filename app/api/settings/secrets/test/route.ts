// POST /api/settings/secrets/test  body { provider, token? }
//   The onboarding "Test" button. Verifies a token WITHOUT enabling sync.
//     - if `token` is supplied, it is stored first (so the test reflects what
//       the user just pasted), then verified.
//     - otherwise the already-stored token is verified.
//   On success markVerified(meta); on failure markInvalid(). Sync sources are
//   NOT toggled here — that happens on the main POST /api/settings/secrets save.
//   Tokens are never echoed (CLAUDE.md #6).

import { NextResponse } from "next/server";
import { setSecret, markVerified, markInvalid, getSecret } from "@/lib/secrets";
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
  if (token) {
    setSecret(provider as Provider, token);
  } else if (!getSecret(provider as Provider)) {
    return NextResponse.json(
      { error: "no stored token for provider; supply a token to test" },
      { status: 400 }
    );
  }

  const result = await verifyProvider(provider as Provider);
  if (result.ok) {
    markVerified(provider as Provider, result.meta ? JSON.stringify(result.meta) : undefined);
    return NextResponse.json({ ok: true, provider, verified: true, meta: result.meta ?? null });
  }
  markInvalid(provider as Provider);
  return NextResponse.json(
    { ok: false, provider, verified: false, error: result.error ?? "verification failed" },
    { status: 400 }
  );
}
