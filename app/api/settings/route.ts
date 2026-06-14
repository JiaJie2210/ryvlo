// GET   /api/settings        → all KV settings as a flat object.
// PATCH /api/settings {key:value, ...}  → upsert one or more settings keys.
//   Values are coerced to strings (the settings table stores TEXT only).
//   Secrets never live here (CLAUDE.md #6) — they are in the `secrets` table.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { setSetting } from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Credential keys that must never leave the server via this endpoint. The
 * passcode hash gates the whole app (auth login/change-passcode read it directly
 * via getSetting()), so the UI never needs it here. Any future `auth_*` secret
 * is excluded too. (redact() can't help — it only scrubs `secrets`-table tokens.)
 */
function isCredentialKey(key: string): boolean {
  return key === "auth_passcode_hash" || key.startsWith("auth_");
}

export function GET() {
  const rows = db.prepare("SELECT key, value FROM settings ORDER BY key").all() as Array<{
    key: string;
    value: string;
  }>;
  const settings: Record<string, string> = {};
  for (const r of rows) {
    if (isCredentialKey(r.key)) continue;
    settings[r.key] = r.value;
  }
  return NextResponse.json({ settings });
}

export async function PATCH(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "body must be an object of key:value" }, { status: 400 });
  }

  const keys = Object.keys(body);
  if (keys.length === 0) {
    return NextResponse.json({ error: "no keys to update" }, { status: 400 });
  }

  const updated: Record<string, string> = {};
  const apply = db.transaction(() => {
    for (const key of keys) {
      const raw = body[key];
      const value =
        typeof raw === "string"
          ? raw
          : typeof raw === "boolean"
            ? raw
              ? "on"
              : "off"
            : raw == null
              ? ""
              : String(raw);
      setSetting(key, value);
      updated[key] = value;
    }
  });
  apply();

  return NextResponse.json({ ok: true, settings: updated });
}
