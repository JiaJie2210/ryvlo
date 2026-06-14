"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, SquareKanban } from "lucide-react";
import { ClayButton } from "@/components/ui/Clay";
import { EmptyState } from "@/components/ui/EmptyState";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { NewProjectModal } from "@/components/projects/NewProjectModal";
import type { ProjectRow } from "@/components/projects/projectStages";
import type { ProjectStatus } from "@/lib/db/types";

interface ProjectsBoardProps {
  projects: ProjectRow[];
}

/**
 * Vertical delivery board (06 §2.4 — linear, not kanban). Each row is a
 * ProjectCard; clicking a stepper dot advances the project via
 * PATCH /api/projects/[id] {status}, applied optimistically here.
 */
export function ProjectsBoard({ projects: initial }: ProjectsBoardProps) {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectRow[]>(initial);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  async function advance(id: string, status: ProjectStatus) {
    const prev = projects;
    setPendingId(id);
    setProjects((ps) => ps.map((p) => (p.id === id ? { ...p, status } : p)));
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      router.refresh();
    } catch {
      setProjects(prev);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-projects-soft">
            <SquareKanban size={22} strokeWidth={2.25} className="text-projects-deep" />
          </span>
          <div>
            <h1 className="font-display text-[22px] font-black text-ink">Projects</h1>
            <p className="font-sans text-[13px] text-ink-soft">
              Delivery from planned to archived
            </p>
          </div>
        </div>
        <ClayButton tone="projects" onClick={() => setModalOpen(true)}>
          <Plus size={17} strokeWidth={2.75} />
          New project
        </ClayButton>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description="Track delivery work here — each project moves through planned, active, review, delivered and archived."
          actionLabel="+ New project"
          onAction={() => setModalOpen(true)}
        />
      ) : (
        <div className="stagger-up flex flex-col gap-4">
          {projects.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              pending={pendingId === p.id}
              onAdvance={advance}
            />
          ))}
        </div>
      )}

      <NewProjectModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={() => router.refresh()}
      />
    </>
  );
}
