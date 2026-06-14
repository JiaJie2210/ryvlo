"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Plus, Users } from "lucide-react";
import { ClayButton, StatBubble } from "@/components/ui/Clay";
import { EmptyState } from "@/components/ui/EmptyState";
import { DealCard } from "@/components/crm/DealCard";
import { NewDealModal } from "@/components/crm/NewDealModal";
import {
  DEAL_STAGES,
  formatDealValue,
  type DealCard as DealCardData,
} from "@/components/crm/dealStages";
import type { DealStage } from "@/lib/db/types";

interface CrmBoardProps {
  deals: DealCardData[];
}

/**
 * The pipeline kanban — 6 fixed clay-well columns. Phase-1 movement is
 * click-to-move (DealCard popover → PATCH /api/deals/[id] {stage}), applied
 * optimistically here and reconciled by router.refresh() on the server read.
 */
export function CrmBoard({ deals: initialDeals }: CrmBoardProps) {
  const router = useRouter();
  const [deals, setDeals] = useState<DealCardData[]>(initialDeals);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  // Desktop drag-drop state: which card is in hand + which column is hovered.
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<DealStage | null>(null);

  // Group + sum per stage in one pass.
  const byStage = useMemo(() => {
    const map = new Map<DealStage, DealCardData[]>();
    for (const s of DEAL_STAGES) map.set(s.key, []);
    for (const d of deals) map.get(d.stage)?.push(d);
    return map;
  }, [deals]);

  // Pipeline total = open value (everything except terminal won/lost).
  const pipelineCents = useMemo(
    () =>
      deals.reduce(
        (sum, d) =>
          d.stage === "won" || d.stage === "lost" ? sum : sum + (d.value_cents ?? 0),
        0,
      ),
    [deals],
  );

  async function move(dealId: string, stage: DealStage) {
    const prev = deals;
    setPendingId(dealId);
    // Optimistic: bump stage + refresh last_touch so the card sorts/labels right.
    setDeals((ds) =>
      ds.map((d) =>
        d.id === dealId ? { ...d, stage, last_touch: new Date().toISOString() } : d,
      ),
    );
    try {
      const res = await fetch(`/api/deals/${dealId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      router.refresh(); // reconcile against the source of truth
    } catch {
      setDeals(prev); // revert on failure
    } finally {
      setPendingId(null);
    }
  }

  // Drop a dragged card onto a column → move it there (no-op if same stage).
  function handleDrop(stage: DealStage) {
    const id = draggingId;
    setOverStage(null);
    setDraggingId(null);
    if (!id) return;
    const card = deals.find((d) => d.id === id);
    if (!card || card.stage === stage) return;
    void move(id, stage);
  }

  if (deals.length === 0) {
    return (
      <>
        <Header
          pipelineLabel={formatDealValue(0)}
          onNew={() => setModalOpen(true)}
        />
        <EmptyState
          title="No deals yet"
          description="Your pipeline is empty. Add the first deal to start tracking it from lead to won."
          actionLabel="+ New deal"
          onAction={() => setModalOpen(true)}
        />
        <NewDealModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          onCreated={() => router.refresh()}
        />
      </>
    );
  }

  return (
    <>
      <Header
        pipelineLabel={formatDealValue(pipelineCents)}
        onNew={() => setModalOpen(true)}
      />

      <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 md:mx-0 md:snap-none md:px-0">
        {DEAL_STAGES.map((stage) => {
          const cards = byStage.get(stage.key) ?? [];
          const sumCents = cards.reduce((s, d) => s + (d.value_cents ?? 0), 0);
          const isOver = overStage === stage.key && draggingId !== null;
          return (
            <section
              key={stage.key}
              aria-label={`${stage.label} stage`}
              onDragOver={(e) => {
                // Only react while a card is actually in hand.
                if (!draggingId) return;
                e.preventDefault(); // allow drop
                e.dataTransfer.dropEffect = "move";
                if (overStage !== stage.key) setOverStage(stage.key);
              }}
              onDragLeave={(e) => {
                // Ignore leaves into descendants; clear only on a real exit.
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                if (overStage === stage.key) setOverStage(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDrop(stage.key);
              }}
              className={clsx(
                "clay-well flex w-[85vw] max-w-[300px] shrink-0 snap-start flex-col gap-3 p-3 transition-colors duration-150 sm:w-[300px]",
                isOver && "clay-drop-target",
              )}
            >
              {/* Column header */}
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-[15px] font-extrabold text-ink">
                    {stage.label}
                  </h2>
                  <span className="tnum inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-clay-3 px-1.5 font-sans text-[11px] font-bold text-ink-soft">
                    {cards.length}
                  </span>
                </div>
                <span className="tnum font-display text-[12px] font-bold text-crm-deep">
                  {formatDealValue(sumCents)}
                </span>
              </div>

              {/* Cards */}
              <div className="stagger-up flex flex-col gap-3">
                {cards.length === 0 ? (
                  <p className="px-1 py-6 text-center font-sans text-[12px] text-ink-faint">
                    Nothing here
                  </p>
                ) : (
                  cards.map((d) => (
                    <DealCard
                      key={d.id}
                      deal={d}
                      pending={pendingId === d.id}
                      onMove={move}
                      dragging={draggingId === d.id}
                      onDragStart={setDraggingId}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setOverStage(null);
                      }}
                    />
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>

      <NewDealModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={() => router.refresh()}
      />
    </>
  );
}

function Header({
  pipelineLabel,
  onNew,
}: {
  pipelineLabel: string;
  onNew: () => void;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-crm-soft">
          <Users size={22} strokeWidth={2.25} className="text-crm-deep" />
        </span>
        <div>
          <h1 className="font-display text-[22px] font-black text-ink">Pipeline</h1>
          <p className="font-sans text-[13px] text-ink-soft">
            <span className="hidden sm:inline">Drag a deal between columns, or tap to move it</span>
            <span className="sm:hidden">Tap a deal to move its stage</span>
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="flex flex-col items-end">
          <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
            Open pipeline
          </span>
          <StatBubble tone="crm" value={pipelineLabel} />
        </div>
        <ClayButton tone="crm" onClick={onNew}>
          <Plus size={17} strokeWidth={2.75} />
          New deal
        </ClayButton>
      </div>
    </div>
  );
}
