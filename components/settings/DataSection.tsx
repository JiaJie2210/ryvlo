"use client";

// Settings → Data. Nightly backups list (GET /api/settings/backups), CSV export
// of the five core tables (/api/settings/export/[table]), and the honest
// manual-restore note — restore is a `cp` while the server is stopped (no
// in-app overwrite, completeness critique #7).

import { useEffect, useState } from "react";
import { Database, Download, FileDown, Sparkles, Trash2 } from "lucide-react";
import { Section } from "./Section";
import { ClayButton } from "@/components/ui/Clay";

interface BackupEntry {
  name: string;
  bytes: number;
  modifiedAt: string;
}

const EXPORT_TABLES = ["clients", "contacts", "deals", "invoices", "agent_actions"] as const;

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type DemoState = "loading" | "present" | "absent";

export function DataSection() {
  const [backups, setBackups] = useState<BackupEntry[] | null>(null);
  const [dir, setDir] = useState<string>("data/backups");
  const [demo, setDemo] = useState<DemoState>("loading");
  const [busy, setBusy] = useState<null | "load" | "clear">(null);
  const [demoErr, setDemoErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/settings/backups", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { backups: [] }))
      .then((data: { backups?: BackupEntry[]; dir?: string }) => {
        if (!alive) return;
        setBackups(data.backups ?? []);
        if (data.dir) setDir(data.dir);
      })
      .catch(() => alive && setBackups([]));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/demo", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { present: false }))
      .then((data: { present?: boolean }) => {
        if (!alive) return;
        setDemo(data.present ? "present" : "absent");
      })
      .catch(() => alive && setDemo("absent"));
    return () => {
      alive = false;
    };
  }, []);

  async function runDemo(action: "load" | "clear") {
    setBusy(action);
    setDemoErr(null);
    try {
      const res = await fetch("/api/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data: { ok?: boolean; present?: boolean; message?: string } = await res
        .json()
        .catch(() => ({}));
      if (!res.ok || !data.ok) {
        setDemoErr(data.message || "Something went wrong. Please try again.");
        return;
      }
      setDemo(data.present ? "present" : "absent");
      // The dashboard reads SQLite server-side; reload so every screen reflects it.
      window.location.reload();
    } catch {
      setDemoErr("Could not reach the server. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section
      title="Data"
      description="Your data, on your Mac. Nightly backups, and exports you can take anywhere."
      icon={Database}
      tint="money"
    >
      {/* Sample data */}
      <div className="mb-5">
        <div className="mb-2 font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
          Sample data
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ClayButton
            tone="money"
            size="sm"
            disabled={busy !== null || demo === "loading"}
            onClick={() => runDemo("load")}
          >
            <Sparkles size={15} strokeWidth={2.5} />
            {busy === "load" ? "Loading…" : demo === "present" ? "Reload sample data" : "Load sample data"}
          </ClayButton>
          {demo === "present" && (
            <ClayButton
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onClick={() => runDemo("clear")}
            >
              <Trash2 size={15} strokeWidth={2.5} />
              {busy === "clear" ? "Clearing…" : "Clear sample data"}
            </ClayButton>
          )}
          {demo === "present" && (
            <span className="rounded-full bg-money-soft px-2.5 py-0.5 font-display text-[11px] font-extrabold text-money-deep">
              loaded
            </span>
          )}
        </div>
        <p className="mt-2 font-sans text-[12px] text-ink-soft">
          Fills every screen with a clearly-fake agency (clients, deals, invoices,
          meetings, ops) so you can try things out. It only adds sample rows —
          <strong> &ldquo;Clear sample data&rdquo; removes exactly those</strong> and
          leaves anything real untouched.
        </p>
        {demoErr && (
          <p className="mt-2 rounded-[12px] bg-bad-soft px-3 py-2 font-sans text-[12px] text-bad-deep">
            {demoErr}
          </p>
        )}
      </div>

      {/* Exports */}
      <div className="mb-5">
        <div className="mb-2 font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
          Export as CSV
        </div>
        <div className="flex flex-wrap gap-2">
          {EXPORT_TABLES.map((t) => (
            <a key={t} href={`/api/settings/export/${t}`} download>
              <ClayButton variant="ghost" size="sm">
                <FileDown size={15} strokeWidth={2.5} />
                {t.replace("_", " ")}
              </ClayButton>
            </a>
          ))}
        </div>
      </div>

      {/* Backups */}
      <div className="mb-2 font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
        Nightly backups
      </div>
      {backups === null ? (
        <div className="h-10 animate-pulse rounded-[14px] bg-clay-2" />
      ) : backups.length === 0 ? (
        <p className="rounded-[14px] bg-bg-deep px-4 py-3 font-sans text-[13px] text-ink-soft shadow-clay-well">
          No backups yet — the first one is written on the nightly job.
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-clay-2 rounded-[16px] bg-bg-deep px-4 shadow-clay-well">
          {backups.map((b) => (
            <div key={b.name} className="flex items-center justify-between gap-3 py-2.5">
              <div className="flex items-center gap-2">
                <Download size={14} strokeWidth={2.25} className="text-money-deep" />
                <span className="font-sans text-[13px] text-ink tnum">{b.name}</span>
              </div>
              <span className="font-sans text-[12px] text-ink-faint tnum">
                {formatBytes(b.bytes)} · {formatDate(b.modifiedAt)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Manual restore note */}
      <p className="mt-4 rounded-[14px] bg-warn-soft px-4 py-3 font-sans text-[12px] text-warn-deep">
        <strong>To restore:</strong> stop Ryvlo, then copy the chosen backup over{" "}
        <code className="font-mono text-[11px]">data/ryvlo.db</code> from{" "}
        <code className="font-mono text-[11px]">{dir}</code>, and start Ryvlo again.
        Restoring while the app is running is intentionally not supported — one
        process owns the database.
      </p>
    </Section>
  );
}
