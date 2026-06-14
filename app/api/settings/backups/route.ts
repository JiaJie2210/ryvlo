// GET /api/settings/backups → the nightly db.backup() files in data/backups/,
// newest first, for the Settings → Data section. Read-only: restore is a manual
// `cp` while the server is stopped (CLAUDE.md / completeness critique #7) — we
// surface the list + sizes + the restore note, never an in-app overwrite.

import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface BackupEntry {
  name: string;
  bytes: number;
  modifiedAt: string;
}

export function GET(): Response {
  const dir = path.join(process.cwd(), "data", "backups");

  let entries: BackupEntry[] = [];
  try {
    entries = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith("ryvlo-") && f.endsWith(".db"))
      .map((name) => {
        const stat = fs.statSync(path.join(dir, name));
        return {
          name,
          bytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        };
      })
      .sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : -1));
  } catch {
    // dir not created yet (no backup has run) → empty list, not an error
    entries = [];
  }

  return NextResponse.json(
    { backups: entries, dir },
    { headers: { "Cache-Control": "no-store" } },
  );
}
