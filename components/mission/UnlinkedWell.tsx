"use client";

/**
 * "Unlinked items" well — Design 06 §2.2 / completeness critique #8. Appears
 * only when there are mirror rows (invoices/meetings) with no client link.
 * The server passes the initial count from todayOverview(); we re-poll
 * /api/unlinked (owned by the CRM/linking agent) to stay current, and link to
 * the CRM where the one-tap assign UI lives.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { Link2Off, ArrowRight } from "lucide-react";

export function UnlinkedWell({ initialCount }: { initialCount: number }) {
  const [count, setCount] = useState(initialCount);

  useEffect(() => {
    let alive = true;
    fetch("/api/unlinked", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { count?: number; total?: number } | null) => {
        if (!alive || !d) return;
        const n = d.count ?? d.total;
        if (typeof n === "number") setCount(n);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (count <= 0) return null;

  return (
    <Link
      href="/crm?filter=unlinked"
      className="clay-well flex items-center gap-3 px-5 py-4 transition-colors duration-200 hover:bg-clay-3"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-warn-soft">
        <Link2Off size={20} strokeWidth={2.25} className="text-warn-deep" />
      </span>
      <div className="flex-1">
        <p className="font-display text-[15px] font-extrabold text-ink">
          {count} unlinked {count === 1 ? "item" : "items"}
        </p>
        <p className="font-sans text-[12px] text-ink-soft">
          Invoices or meetings with no client — assign them to keep the CRM honest.
        </p>
      </div>
      <ArrowRight size={18} strokeWidth={2.5} className="shrink-0 text-ink-soft" />
    </Link>
  );
}
