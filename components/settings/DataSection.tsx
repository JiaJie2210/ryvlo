"use client";

// Settings → Data. Nightly backups list (GET /api/settings/backups), CSV export
// of the five core tables (/api/settings/export/[table]), and the honest
// manual-restore note — restore is a `cp` while the server is stopped (no
// in-app overwrite, completeness critique #7).

import { useEffect, useState } from "react";
import { Database, Download, FileDown } from "lucide-react";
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

export function DataSection() {
  const [backups, setBackups] = useState<BackupEntry[] | null>(null);
  const [dir, setDir] = useState<string>("data/backups");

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

  return (
    <Section
      title="Data"
      description="Your data, on your Mac. Nightly backups, and exports you can take anywhere."
      icon={Database}
      tint="money"
    >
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
