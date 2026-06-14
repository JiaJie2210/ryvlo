// better-sqlite3 singleton — the ONE writing connection for the whole process
// (route handlers, server components, sync loop, agent tool handlers).
// External processes never open this file; they call localhost HTTP.

import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { migrations } from "./migrations";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "ryvlo.db");

declare global {
  // eslint-disable-next-line no-var
  var __ryvloDb: Database.Database | undefined;
}

function open(): Database.Database {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  try {
    fs.chmodSync(DATA_DIR, 0o700);
  } catch {
    /* best effort */
  }
  const d = new Database(DB_PATH);
  d.pragma("journal_mode = WAL");
  d.pragma("busy_timeout = 5000");
  d.pragma("foreign_keys = ON");
  d.pragma("synchronous = NORMAL");
  migrate(d);
  return d;
}

function migrate(d: Database.Database) {
  // Single BEGIN IMMEDIATE transaction: the write lock is acquired before
  // user_version is read, so two processes/connections opening a fresh db at
  // once (the instrumentation hook + first request, or `next build` + start)
  // can't both re-run a migration. The second migrator waits on the lock, then
  // sees the first's committed version and does nothing — instead of failing
  // with "table clients already exists".
  const run = d.transaction(() => {
    const current = d.pragma("user_version", { simple: true }) as number;
    for (let v = current; v < migrations.length; v++) {
      d.exec(migrations[v]);
    }
    if (current < migrations.length) {
      d.pragma(`user_version = ${migrations.length}`);
    }
  });
  run.immediate();
}

export const db: Database.Database = globalThis.__ryvloDb ?? (globalThis.__ryvloDb = open());

export function uuid(): string {
  return crypto.randomUUID();
}

/** Online backup + integrity check. Returns the backup path. */
export async function backupDb(): Promise<string> {
  const dir = path.join(DATA_DIR, "backups");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const dest = path.join(dir, `ryvlo-${stamp}.db`);
  await db.backup(dest);
  const check = new Database(dest, { readonly: true });
  const result = check.pragma("integrity_check", { simple: true });
  check.close();
  if (result !== "ok") {
    fs.rmSync(dest, { force: true });
    throw new Error(`backup integrity_check failed: ${String(result)}`);
  }
  // prune to last 14
  const all = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith("ryvlo-") && f.endsWith(".db"))
    .sort();
  for (const f of all.slice(0, Math.max(0, all.length - 14))) {
    fs.rmSync(path.join(dir, f), { force: true });
  }
  return dest;
}
