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

interface NavSpec {
  href: string;
  icon: LucideIcon;
  tint: DockTint;
  label: string;
}

/** Single source of truth for the nav set — both dock + mobile bar render it. */
const NAV: NavSpec[] = [
  { href: "/", icon: Sparkles, tint: "ryvlo", label: "Home" },
  { href: "/crm", icon: Users, tint: "crm", label: "CRM" },
  { href: "/projects", icon: SquareKanban, tint: "projects", label: "Projects" },
  { href: "/ops", icon: Activity, tint: "ops", label: "Ops" },
  { href: "/money", icon: Coins, tint: "money", label: "Money" },
  { href: "/activity", icon: ScrollText, tint: "ink", label: "Activity" },
  { href: "/settings", icon: Settings2, tint: "ink", label: "Settings" },
];

function isActive(pathname: string, href: string): boolean {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

/* ============================ desktop dock item ============================ */

function DockItem({ href, icon: Icon, tint, label }: NavSpec) {
  const pathname = usePathname();
  const active = isActive(pathname, href);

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

/* ============================ mobile tab item ============================ */

/** A ≥44px square tap target for the bottom bar. Active = tinted icon +
 *  module-colored top pill (mirrors the desktop edge pill). Icon-only to stay
 *  dense at 375px; the accessible name comes from aria-label/title. */
function TabItem({ href, icon: Icon, tint, label }: NavSpec) {
  const pathname = usePathname();
  const active = isActive(pathname, href);

  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      aria-current={active ? "page" : undefined}
      className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] transition duration-150 ${
        active ? "bg-bg-deep shadow-clay-well" : "active:scale-95"
      }`}
    >
      {active && (
        <span
          className={`absolute left-1/2 top-0.5 h-1 w-5 -translate-x-1/2 rounded-full ${PILL_BG[tint]}`}
        />
      )}
      <Icon
        size={22}
        strokeWidth={2.25}
        className={active ? ACTIVE_ICON[tint] : "text-ink-soft"}
      />
    </Link>
  );
}

/* ================================ shell ================================ */

export function Dock() {
  const { state } = useAgent();

  const openChat = () =>
    window.dispatchEvent(new CustomEvent(CHAT_TOGGLE_EVENT));

  return (
    <>
      {/* ===== Desktop: left clay slab (≥768px) ===== */}
      <nav
        aria-label="Ryvlo navigation"
        className="clay-float fixed bottom-4 left-4 top-4 z-30 hidden w-[84px] flex-col items-center gap-3 py-5 md:flex"
      >
        {/* Mascot button — the app logo; click toggles the chat drawer */}
        <button
          type="button"
          aria-label="Talk to Ryvlo"
          title="Talk to Ryvlo"
          onClick={openChat}
          className="clay-pressable flex h-14 w-14 items-center justify-center rounded-full"
        >
          <Ryvlo state={state} size={56} />
        </button>

        {/* Divider */}
        <span className="h-0.5 w-8 rounded-full bg-clay-3" />

        {/* Module dock items (home → activity) */}
        {NAV.slice(0, 6).map((n) => (
          <DockItem key={n.href} {...n} />
        ))}

        <span className="flex-1" />

        {/* Settings */}
        <DockItem {...NAV[6]} />

        {/* Kill switch — pinned last, always visible */}
        <KillSwitch />
      </nav>

      {/* ===== Mobile: bottom tab bar (<768px) =====
          Mascot (chat) + kill switch are pinned; the full nav set (all 7 items,
          same as desktop) sits in a horizontally-scrollable middle strip so
          nothing is dropped and every tap target stays ≥44px even at 375px. */}
      <nav
        aria-label="Ryvlo navigation"
        className="clay-float pb-safe fixed inset-x-2.5 bottom-2.5 z-30 flex items-center gap-1 rounded-[24px] px-1.5 py-1.5 md:hidden"
      >
        {/* Mascot / chat — leftmost, doubles as the app logo */}
        <button
          type="button"
          aria-label="Talk to Ryvlo"
          title="Talk to Ryvlo"
          onClick={openChat}
          className="clay-pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <Ryvlo state={state} size={40} />
        </button>

        {/* All nav items, scrollable if they overflow the viewport width. */}
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {NAV.map((n) => (
            <TabItem key={n.href} {...n} />
          ))}
        </div>

        {/* Kill switch — always reachable on phones too. */}
        <div className="flex shrink-0 items-center">
          <KillSwitch compact />
        </div>
      </nav>
    </>
  );
}
