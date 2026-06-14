"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { ClayButton, ClayInput } from "@/components/ui/Clay";
import { PROJECT_TYPE_LABEL, type ClientOption } from "@/components/projects/projectStages";
import type { ProjectType } from "@/lib/db/types";

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const TYPE_OPTIONS: ProjectType[] = ["website", "crm_setup", "automation", "other"];

export function NewProjectModal({ open, onClose, onCreated }: NewProjectModalProps) {
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [name, setName] = useState("");
  const [clientId, setClientId] = useState("");
  const [type, setType] = useState<ProjectType | "">("");
  const [due, setDue] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setClientId("");
    setType("");
    setDue("");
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
        /* client optional */
      }
    })();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function submit() {
    const n = name.trim();
    if (!n) {
      setError("A project needs a name.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: n,
          client_id: clientId || null,
          type: type || null,
          // Date input gives YYYY-MM-DD; store an ISO instant (end of that local day).
          due_date: due ? new Date(`${due}T23:59:59`).toISOString() : null,
        }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      onCreated();
      onClose();
    } catch {
      setError("Couldn't save the project. Is the server running?");
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New project"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="absolute inset-0 bg-ink/20 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden
      />
      <div className="clay-float relative z-10 w-full max-w-[420px] animate-fade-up p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="font-display text-[19px] font-extrabold text-ink">New project</h2>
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
          <label className="flex flex-col gap-1.5">
            <span className="font-sans text-[12px] font-semibold text-ink-soft">Name</span>
            <ClayInput
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme marketing site"
              onKeyDown={(e) => e.key === "Enter" && void submit()}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-sans text-[12px] font-semibold text-ink-soft">Client</span>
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
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-sans text-[12px] font-semibold text-ink-soft">
              Type <span className="font-normal text-ink-faint">(optional)</span>
            </span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as ProjectType | "")}
              className="h-11 w-full rounded-[16px] bg-bg-deep px-4 font-sans text-[14px] text-ink shadow-clay-well focus:outline-none focus:ring-[3px] focus:ring-ryvlo-500/35"
            >
              <option value="">Unspecified</option>
              {TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {PROJECT_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-sans text-[12px] font-semibold text-ink-soft">
              Due date <span className="font-normal text-ink-faint">(optional)</span>
            </span>
            <ClayInput
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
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
              tone="projects"
              size="md"
              onClick={() => void submit()}
              disabled={submitting || !name.trim()}
            >
              {submitting ? "Saving…" : "Create project"}
            </ClayButton>
          </div>
        </div>
      </div>
    </div>
  );
}
