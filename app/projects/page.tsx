// Projects delivery board — server component. Reads projects (joined with
// client name + the latest mirrored Vercel deployment state for linked
// projects) from SQLite and hands them to the ProjectsBoard client island.

import { db } from "@/lib/db";
import { ProjectsBoard } from "@/components/projects/ProjectsBoard";
import type { ProjectRow } from "@/components/projects/projectStages";

export const dynamic = "force-dynamic";

function loadProjects(): ProjectRow[] {
  // Latest deployment per Vercel project id mirrors into vercel_state.
  // Sync owns the deployments table; we only read it (CLAUDE.md #5: deploy
  // health is a mirror, never cross-computed).
  return db
    .prepare(
      `SELECT
         p.id,
         p.client_id,
         c.name AS client_name,
         p.name,
         p.type,
         p.status,
         p.due_date,
         p.notes,
         p.vercel_project_id,
         (
           SELECT dep.state FROM deployments dep
           WHERE dep.project_id_vercel = p.vercel_project_id
           ORDER BY COALESCE(dep.created_at_vercel, dep.synced_at) DESC
           LIMIT 1
         ) AS vercel_state
       FROM projects p
       LEFT JOIN clients c ON c.id = p.client_id AND c.deleted_at IS NULL
       WHERE p.deleted_at IS NULL
       ORDER BY
         CASE p.status
           WHEN 'active' THEN 0
           WHEN 'review' THEN 1
           WHEN 'planned' THEN 2
           WHEN 'delivered' THEN 3
           WHEN 'archived' THEN 4
           ELSE 5
         END,
         CASE WHEN p.due_date IS NULL THEN 1 ELSE 0 END,
         p.due_date ASC,
         p.created_at DESC`,
    )
    .all() as ProjectRow[];
}

export default function ProjectsPage() {
  const projects = loadProjects();
  return (
    <div className="animate-fade-up">
      <ProjectsBoard projects={projects} />
    </div>
  );
}
