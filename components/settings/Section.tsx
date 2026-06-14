"use client";

// Settings section wrapper — a titled clay-card with an icon squircle, matching
// the module-tinted card header pattern. Pure presentation.

import type { LucideIcon } from "lucide-react";
import { ClayCard, type ModuleKey } from "@/components/ui/Clay";

export function Section({
  title,
  description,
  icon,
  tint = "ryvlo",
  children,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  tint?: ModuleKey | "ryvlo";
  children: React.ReactNode;
}) {
  return (
    <ClayCard tint={tint} icon={icon} title={title}>
      {description && (
        <p className="-mt-2 mb-4 font-sans text-[13px] text-ink-soft">{description}</p>
      )}
      {children}
    </ClayCard>
  );
}
