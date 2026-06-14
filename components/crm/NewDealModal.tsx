"use client";

import { useEffect, useState } from "react";
import { X, UserPlus } from "lucide-react";
import { ClayButton, ClayInput } from "@/components/ui/Clay";
import type { ClientOption } from "@/components/crm/dealStages";

interface NewDealModalProps {
  open: boolean;
  onClose: () => void;
  /** Called after a successful POST /api/deals so the board can refresh. */
  onCreated: () => void;
}

/** Parse "$1,200" / "1200" / "1.2k" leniently → cents, or null. */
function parseValueToCents(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const k = cleaned.endsWith("k");
  const n = Number.parseFloat(k ? cleaned.slice(0, -1) : cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round((k ? n * 1000 : n) * 100);
}

export function NewDealModal({ open, onClose, onCreated }: NewDealModalProps) {
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [title, setTitle] = useState("");
  const [clientId, setClientId] = useState<string>("");
  const [value, setValue] = useState("");

  // Inline "+ new client"
  const [addingClient, setAddingClient] = useState(false);
  const [newClientName, setNewClientName] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load clients + reset whenever the modal opens.
  useEffect(() => {
    if (!open) return;
    setTitle("");
    setClientId("");
    setValue("");
    setAddingClient(false);
    setNewClientName("");
    setError(null);
    setSubmitting(false);
    void (async () => {
      try {
        const res = await fetch("/api/clients", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { clients?: ClientOption[] };
          setClients(data.clients ?? []);
        }
      } catch {
        /* leave empty — client is optional on a deal */
      }
    })();
  }, [open]);

  // Escape closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function createInlineClient() {
    const name = newClientName.trim();
    if (!name) return;
    setError(null);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = (await res.json()) as { client?: ClientOption };
      const created = data.client;
      if (created) {
        setClients((prev) => [created, ...prev]);
        setClientId(created.id);
      }
      setAddingClient(false);
      setNewClientName("");
    } catch {
      setError("Couldn't create that client.");
    }
  }

  async function submit() {
    const t = title.trim();
    if (!t) {
      setError("A deal needs a title.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/deals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: t,
          client_id: clientId || null,
          value_cents: parseValueToCents(value),
        }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      onCreated();
      onClose();
    } catch {
      setError("Couldn't save the deal. Is the server running?");
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New deal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="absolute inset-0 bg-ink/20 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden
      />
      <div className="clay-float relative z-10 w-full max-w-[420px] animate-fade-up p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="font-display text-[19px] font-extrabold text-ink">New deal</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="clay-pressable flex h-9 w-9 items-center justify-center rounded-full bg-clay-2 text-ink-soft hover:bg-clay-3"
          >
            <X size={18} strokeWidth={2.5} />
          </button>
        </div>

        <div className="flex flex-col gap-4">
          {/* Title */}
          <label className="flex flex-col gap-1.5">
            <span className="font-sans text-[12px] font-semibold text-ink-soft">Title</span>
            <ClayInput
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Acme website rebuild"
              onKeyDown={(e) => {
                if (e.key === "Enter") void submit();
              }}
            />
          </label>

          {/* Client + inline add */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="font-sans text-[12px] font-semibold text-ink-soft">Client</span>
              {!addingClient && (
                <button
                  type="button"
                  onClick={() => setAddingClient(true)}
                  className="inline-flex items-center gap-1 font-sans text-[12px] font-semibold text-crm-deep hover:underline"
                >
                  <UserPlus size={13} strokeWidth={2.5} />
                  new client
                </button>
              )}
            </div>

            {addingClient ? (
              <div className="flex gap-2">
                <ClayInput
                  autoFocus
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  placeholder="Client name"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void createInlineClient();
                    if (e.key === "Escape") {
                      setAddingClient(false);
                      setNewClientName("");
                    }
                  }}
                />
                <ClayButton
                  size="sm"
                  tone="crm"
                  className="shrink-0"
                  onClick={() => void createInlineClient()}
                  disabled={!newClientName.trim()}
                >
                  Add
                </ClayButton>
              </div>
            ) : (
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="h-11 w-full rounded-[16px] bg-bg-deep px-4 font-sans text-[14px] text-ink shadow-clay-well focus:outline-none focus:ring-[3px] focus:ring-ryvlo-500/35"
              >
                <option value="">No client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Value */}
          <label className="flex flex-col gap-1.5">
            <span className="font-sans text-[12px] font-semibold text-ink-soft">
              Value <span className="font-normal text-ink-faint">(optional)</span>
            </span>
            <ClayInput
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="$5,000"
              inputMode="decimal"
              onKeyDown={(e) => {
                if (e.key === "Enter") void submit();
              }}
            />
          </label>

          {error && (
            <p className="font-sans text-[12px] font-semibold text-bad-deep">{error}</p>
          )}

          <div className="mt-1 flex justify-end gap-2">
            <ClayButton variant="ghost" size="md" onClick={onClose}>
              Cancel
            </ClayButton>
            <ClayButton
              tone="crm"
              size="md"
              onClick={() => void submit()}
              disabled={submitting || !title.trim()}
            >
              {submitting ? "Saving…" : "Create deal"}
            </ClayButton>
          </div>
        </div>
      </div>
    </div>
  );
}
