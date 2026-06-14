"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Coins,
  ScrollText,
  Settings2,
  Sparkles,
  SquareKanban,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Ryvlo } from "@/components/mascot/Ryvlo";
import { KillSwitch } from "@/components/agent/KillSwitch";
import { useAgent } from "@/components/agent/AgentContext";

/** Window event the mascot button dispatches; ChatDrawer listens for it. */
const CHAT_TOGGLE_EVENT = "ryvlo:toggle-chat";

type DockTint = "ryvlo" | "crm" | "projects" | "ops" | "money" | "ink";

const ACTIVE_ICON: Record<DockTint, string> = {
  ryvlo: "text-ryvlo-500",
  crm: "text-crm",
  projects: "text-projects",
  ops: "text-ops",
  money: "text-money",
  ink: "text-ink",
};

const PILL_BG: Record<DockTint, string> = {
  ryvlo: "bg-ryvlo-500",
  crm: "bg-crm",
  projects: "bg-projects",
  ops: "bg-ops",
  money: "bg-money",
  ink: "bg-ink",
};

interface DockItemProps {
  href: string;
  icon: LucideIcon;
  tint: DockTint;
  label: string;
}

function DockItem({ href, icon: Icon, tint, label }: DockItemProps) {
  const pathname = usePathname();
  const active =
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      aria-current={active ? "page" : undefined}
      className={`group relative flex h-14 w-14 items-center justify-center rounded-[18px] transition duration-200 ${
        active
          ? "bg-bg-deep shadow-clay-well" // pressed INTO the dock
          : "hover:bg-clay hover:shadow-clay"
      }`}
    >
      {active && (
        <span
          className={`absolute -left-3.5 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full ${PILL_BG[tint]}`}
        />
      )}
      <Icon
        size={24}
        strokeWidth={2.25}
        className={
          active
            ? ACTIVE_ICON[tint]
            : "text-ink-soft transition-colors duration-200 group-hover:text-ink"
        }
      />
    </Link>
  );
}

export function Dock() {
  const { state } = useAgent();

  return (
    <nav
      aria-label="Ryvlo navigation"
      className="clay-float fixed bottom-4 left-4 top-4 z-30 flex w-[84px] flex-col items-center gap-3 py-5"
    >
      {/* Mascot button — the app logo; click toggles the chat drawer */}
      <button
        type="button"
        aria-label="Talk to Ryvlo"
        title="Talk to Ryvlo"
        onClick={() => window.dispatchEvent(new CustomEvent(CHAT_TOGGLE_EVENT))}
        className="clay-pressable flex h-14 w-14 items-center justify-center rounded-full"
      >
        <Ryvlo state={state} size={56} />
      </button>

      {/* Divider */}
      <span className="h-0.5 w-8 rounded-full bg-clay-3" />

      {/* Module dock items */}
      <DockItem href="/" icon={Sparkles} tint="ryvlo" label="Home" />
      <DockItem href="/crm" icon={Users} tint="crm" label="CRM" />
      <DockItem href="/projects" icon={SquareKanban} tint="projects" label="Projects" />
      <DockItem href="/ops" icon={Activity} tint="ops" label="Ops" />
      <DockItem href="/money" icon={Coins} tint="money" label="Money" />

      {/* Activity feed (unread badge intentionally hidden for now) */}
      <DockItem href="/activity" icon={ScrollText} tint="ink" label="Activity" />

      <span className="flex-1" />

      <DockItem href="/settings" icon={Settings2} tint="ink" label="Settings" />

      {/* Kill switch — pinned last, always visible */}
      <KillSwitch />
    </nav>
  );
}
