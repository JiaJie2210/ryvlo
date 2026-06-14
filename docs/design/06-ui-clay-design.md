# Ryvlo — Claymorphism 3D Design Specification

"Ultra realistic but cartoon." Everything below is buildable with Tailwind v4 `@theme` + `@utility`, React 19, inline SVG, and zero 3D libraries. Values are final — no further design decisions needed.

---

## 1. Design System

### 1.1 Color Palette

The world of Ryvlo is a soft lavender-putty desk on which clay objects sit. Shadows are **never black** — they are tinted with the canvas hue (`rgba(76, 66, 128, …)`), which is what sells the "realistic clay under warm studio light" effect.

| Role | Token | Hex | Use |
|---|---|---|---|
| Canvas | `bg` | `#ECEAF6` | Page background (body) |
| Canvas deep | `bg-deep` | `#E1DEEF` | Behind wells, kanban troughs |
| Clay surface | `clay` | `#F6F4FD` | Default card top color |
| Clay mid | `clay-2` | `#EDEAF8` | Card bottom gradient stop, dividers |
| Clay dark | `clay-3` | `#E4E0F2` | Gauge tracks, disabled fills |
| Ink | `ink` | `#2D2A45` | Headings, primary text (warm plum-navy, not black) |
| Ink soft | `ink-soft` | `#6E6A8F` | Secondary text, labels |
| Ink faint | `ink-faint` | `#A7A3C2` | Placeholders, timestamps |
| **Ryvlo brand / mascot** | `ryvlo` | `#7C5CFF` | Mascot body, chat, focus rings, ⌘K |
| Ryvlo light | `ryvlo-300` | `#B3A1FF` | Mascot highlights, thinking dots |
| Ryvlo deep | `ryvlo-600` | `#6847E8` | Button pressed, links |
| Ryvlo soft | `ryvlo-soft` | `#ECE7FF` | Chat bubble fill, selected states |

**Module accents** (each gets `DEFAULT` / `-deep` / `-soft`; `-deep` is the only one used as text color, always on `-soft` backgrounds, to keep AA contrast):

| Module | DEFAULT | -deep | -soft |
|---|---|---|---|
| CRM & Sales (coral) | `#FF7A68` | `#C9402F` | `#FFE6E1` |
| Projects (sky) | `#5B9DFF` | `#2A66C4` | `#E0ECFF` |
| Ops (teal) | `#2BC5B4` | `#0E8273` | `#D8F6F2` |
| Money (gold) | `#FFB94A` | `#A86A0B` | `#FFEFD2` |

**Semantic** (reserved for status only — never decorative):

| State | DEFAULT | -deep | -soft |
|---|---|---|---|
| good | `#3EC97E` | `#1B824A` | `#DCF6E8` |
| warn | `#FFB020` | `#8F5E00` | `#FFF1D6` |
| bad | `#F4564E` | `#B0271F` | `#FDE2E0` |

Money-gold vs warn-amber are deliberately distinct temperatures (`#FFB94A` vs `#FFB020` differ in context: money is always inside Money module chrome, warn always sits on a `warn-soft` pill with the `-deep` text).

### 1.2 The Claymorphism Recipe

A clay object = **4-layer shadow + vertical micro-gradient + hairline white border + big radius**. This is the entire trick; apply it religiously and nothing else.

1. Outer ambient drop (soft, large, lavender-tinted)
2. Outer contact shadow (tight, darker — "sitting on the desk")
3. Inset top highlight (white — "studio light from above")
4. Inset bottom shade ("clay thickness")

Wells (pressed surfaces) invert layers 3 & 4 and drop the outer shadows.

### 1.3 `app/globals.css` — complete `@theme` + utilities (paste-ready)

```css
@import "tailwindcss";

@theme {
  /* ===== Typography ===== */
  --font-display: var(--font-nunito), ui-rounded, "SF Pro Rounded", system-ui, sans-serif;
  --font-sans: var(--font-inter), ui-sans-serif, system-ui, sans-serif;

  /* ===== Canvas & ink ===== */
  --color-bg: #ECEAF6;
  --color-bg-deep: #E1DEEF;
  --color-ink: #2D2A45;
  --color-ink-soft: #6E6A8F;
  --color-ink-faint: #A7A3C2;

  /* ===== Clay surfaces ===== */
  --color-clay: #F6F4FD;
  --color-clay-2: #EDEAF8;
  --color-clay-3: #E4E0F2;

  /* ===== Brand / mascot ===== */
  --color-ryvlo-300: #B3A1FF;
  --color-ryvlo-500: #7C5CFF;
  --color-ryvlo-600: #6847E8;
  --color-ryvlo-soft: #ECE7FF;

  /* ===== Module accents ===== */
  --color-crm: #FF7A68;      --color-crm-deep: #C9402F;      --color-crm-soft: #FFE6E1;
  --color-projects: #5B9DFF; --color-projects-deep: #2A66C4; --color-projects-soft: #E0ECFF;
  --color-ops: #2BC5B4;      --color-ops-deep: #0E8273;      --color-ops-soft: #D8F6F2;
  --color-money: #FFB94A;    --color-money-deep: #A86A0B;    --color-money-soft: #FFEFD2;

  /* ===== Semantic ===== */
  --color-good: #3EC97E; --color-good-deep: #1B824A; --color-good-soft: #DCF6E8;
  --color-warn: #FFB020; --color-warn-deep: #8F5E00; --color-warn-soft: #FFF1D6;
  --color-bad:  #F4564E; --color-bad-deep:  #B0271F; --color-bad-soft:  #FDE2E0;

  /* ===== Radii ===== */
  --radius-clay-sm: 16px;   /* buttons, chips, inputs */
  --radius-clay: 24px;      /* cards */
  --radius-clay-lg: 32px;   /* dock, drawer, modals, hero tiles */

  /* ===== Clay shadows (the recipe) ===== */
  --shadow-clay:
    0 6px 14px rgba(76, 66, 128, 0.14),
    0 2px 4px rgba(76, 66, 128, 0.08),
    inset 0 2px 3px rgba(255, 255, 255, 0.95),
    inset 0 -3px 5px rgba(76, 66, 128, 0.09);
  --shadow-clay-float:
    0 18px 36px rgba(76, 66, 128, 0.22),
    0 6px 12px rgba(76, 66, 128, 0.10),
    inset 0 2px 3px rgba(255, 255, 255, 0.95),
    inset 0 -4px 8px rgba(76, 66, 128, 0.10);
  --shadow-clay-well:
    inset 0 3px 7px rgba(76, 66, 128, 0.18),
    inset 0 -2px 3px rgba(255, 255, 255, 0.75);
  --shadow-clay-pressed:
    0 1px 2px rgba(76, 66, 128, 0.10),
    inset 0 3px 6px rgba(76, 66, 128, 0.16),
    inset 0 -1px 2px rgba(255, 255, 255, 0.6);

  /* ===== Motion ===== */
  --ease-squish: cubic-bezier(0.34, 1.56, 0.64, 1);
}

:root { color-scheme: light; } /* v1 is light-only; clay reads best in light */

body {
  background: var(--color-bg);
  color: var(--color-ink);
  font-family: var(--font-sans);
  -webkit-font-smoothing: antialiased;
}

/* ===== Compound clay utilities ===== */
@utility clay-card {
  background: linear-gradient(180deg, #FBFAFF 0%, #F1EEFA 100%);
  border-radius: var(--radius-clay);
  border: 1px solid rgba(255, 255, 255, 0.65);
  box-shadow: var(--shadow-clay);
}
@utility clay-float {
  background: linear-gradient(180deg, #FCFBFF 0%, #F2EFFA 100%);
  border-radius: var(--radius-clay-lg);
  border: 1px solid rgba(255, 255, 255, 0.7);
  box-shadow: var(--shadow-clay-float);
}
@utility clay-well {
  background: var(--color-bg-deep);
  border-radius: var(--radius-clay);
  box-shadow: var(--shadow-clay-well);
}
@utility clay-pressable {
  transition: transform 150ms var(--ease-squish), box-shadow 150ms ease-out;
}
.clay-pressable:active {
  transform: scale(0.96) translateY(1px);
  box-shadow: var(--shadow-clay-pressed);
}

/* Tabular numerals for all data */
@utility tnum { font-variant-numeric: tabular-nums; }

/* ===== Keyframes ===== */
@keyframes blob-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
@keyframes blink { 0%,92%,100% { transform: scaleY(1); } 95% { transform: scaleY(0.08); } }
@keyframes think-orbit { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes pulse-ring { 0% { transform: scale(1); opacity: .5; } 100% { transform: scale(1.6); opacity: 0; } }
@keyframes fade-up { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes shimmer { 100% { transform: translateX(100%); } }
.animate-fade-up { animation: fade-up .35s ease-out both; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
}
```

### 1.4 Typography

Load via `next/font/google` in `app/layout.tsx`: **Nunito** (weights 700, 800, 900 → CSS var `--font-nunito`) and **Inter** (400, 500, 600, 700 → `--font-inter`).

| Use | Class recipe |
|---|---|
| Page title | `font-display font-900 text-[28px] tracking-tight text-ink` |
| Card title | `font-display font-800 text-[17px] text-ink` |
| Big stat number | `font-display font-900 text-[34px] tnum` |
| Body / data | `font-sans text-[14px] text-ink` |
| Label / eyebrow | `font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft` |
| Timestamp / meta | `font-sans text-[12px] text-ink-faint tnum` |

Rule: **Nunito for anything emotional** (titles, big numbers, mascot speech, buttons), **Inter for anything dense** (tables, rows, chat body, audit details). Never set body copy in Nunito.

### 1.5 Depth Levels (strict z-hierarchy)

| Level | Utility | Used by |
|---|---|---|
| 0 — Desk | `bg-bg` (flat) | Page background |
| −1 — Well | `clay-well` | Inputs, kanban column troughs, toggle tracks, search bar, gauge tracks |
| 1 — Raised | `clay-card` | All cards, rows-as-cards, dock items |
| 2 — Floating | `clay-float` | Dock slab, chat drawer, modals, ⌘K palette, mascot, kill-switch housing |
| Pressed | `:active → shadow-clay-pressed` | Any pressable, momentarily |

**Nesting rule:** never put a raised card inside a raised card. Inside a card you may only use: flat content, wells, or chips. Maximum visible depth stack in any region: desk → well → raised → floating (4 layers).

---

## 2. Layout

### 2.1 App Shell — left clay dock

A floating vertical clay slab (not a full-height flat sidebar — it must look like an object on the desk).

- Position: `fixed left-4 top-4 bottom-4`, width **84px**, `clay-float` (radius 32px), content column with `py-5 gap-3`.
- Main content: `pl-[116px] pr-6 py-6` (84 + 16 margin + 16 gutter), max-width none — this is a desktop dashboard.
- Dock contents, top → bottom:
  1. **Mascot button** (56×56) — Ryvlo's face; click opens chat drawer. This is the app logo.
  2. Divider (2px `bg-clay-3` rounded pill, 32px wide)
  3. **Module DockItems** (56×56 each): Home (sparkle icon, `ryvlo`), CRM (`users`, coral), Projects (`kanban-square`, sky), Ops (`activity`, teal), Money (`coins`, gold)
  4. **Activity** DockItem (`scroll-text`, ink) with unread-count badge (bad-colored clay pill)
  5. `flex-1` spacer
  6. **Settings** DockItem (`settings-2`)
  7. **Kill switch** (see 2.5) — pinned last, always visible
- DockItem spec: 56×56, `rounded-[18px]`, icon `lucide` 24px `stroke-[2.25]`. Inactive: flat, icon `text-ink-soft`, hover gets `clay-card` shadow + icon darkens. Active: `clay-well` (pressed INTO the dock — a clay button that stays pushed) + icon in module color + a 4×20px module-colored rounded pill on the left edge.

### 2.2 Mission Control (`app/page.tsx`)

12-column grid, `gap-5`:

```
┌────────────────────────────────────────────────────────────┐
│ Row 1 (flat, no card): "Good morning, Jie" (display 28px)  │
│ + date · AgentStatusChip ("Ryvlo is watching · 3 actions    │
│ today") · streak of HealthDots mirroring ops               │
├──────────────────┬──────────────────┬──────────────────────┤
│ TODAY (span 4)   │ TASKS (span 4)   │ MONEY SNAPSHOT (4)   │
│ clay-card, sky   │ clay-card        │ clay-card, gold icon │
│ icon-squircle.   │ checkbox wells,  │ squircle. MRR +      │
│ Calendly mtgs as │ done = squish +  │ outstanding StatBub- │
│ time-rail rows   │ strikethrough    │ bles + 30d Sparkline │
├──────────────────┴────────┬─────────┴──────────────────────┤
│ OPS HEALTH (span 6)       │ RYVLO ACTIVITY (span 6)         │
│ grid of HealthDot chips:  │ last 6 ActivityRows, compact;  │
│ Vercel·Make·Sentry·Supa-  │ "View all →" → /activity       │
│ base·Stripe·Cloudflare    │                                │
└───────────────────────────┴────────────────────────────────┘
        ┌──────────────────────────────────────┐
        │  ◉  Ask Ryvlo anything…          ⌘K   │   ← floating capsule
        └──────────────────────────────────────┘
```

The **chat entry capsule** floats `fixed bottom-6 left-1/2 -translate-x-1/2`, width 520px, height 56px, `clay-float rounded-full`, mini mascot face (28px) at left, `text-ink-faint` placeholder, kbd chip `⌘K` at right in a `clay-well rounded-[8px] px-2`. Click or ⌘K → opens chat drawer with focus in input.

### 2.3 Where chat lives — both drawer and command bar

- **Chat drawer** (the conversation): right-side overlay, `fixed right-4 top-4 bottom-4`, width **400px**, `clay-float`, slides in with `translate-x` 250ms ease-out. Header: mascot (40px) + state label ("thinking…" / "ready") + minimize. Body: ChatBubbles. Footer: input well + send ClayButton. Shortcut **⌘J** toggles; mascot click toggles; submitting from the ⌘K capsule opens it with the message sent.
- **⌘K command palette** (quick actions): centered `clay-float` panel, 560px, search well on top, fuzzy list of actions ("Create payment link…", "Draft follow-up to…", "Re-run failed scenario…", "Go to Money"). Selecting an *action* hands it to the agent and opens the drawer to show progress.

### 2.4 Module screens

**CRM — `app/crm/page.tsx` (kanban pipeline).** Horizontal scroll row of PipelineColumns. Each column: `clay-well` trough (width 300px, `p-3`, radius 24px) with flat header (stage name, count chip, sum of deal values in `tnum`). Deal cards: `clay-card rounded-[16px] p-4` — client name (display 700 15px), value StatBubble (coral-soft), next-step line (Inter 12px ink-soft), "last touch 3d" timestamp, tiny source favicon (Apollo/Gmail). Drag: card lifts to `shadow-clay-float` + `rotate-2 scale-105`; drop target column trough brightens to `bg-clay-3`. Right edge: "＋ stage" ghost column. Top bar: pipeline total StatBubble + "Ryvlo suggests" chip (coral) when the agent has a queued follow-up.

**Projects — `app/projects/page.tsx` (delivery board).** One `clay-card` row-card per client project, stacked vertically (not kanban — delivery is linear). Each: client avatar squircle (sky-soft), project name, **stage stepper** (Discovery → Build → Review → Live: 5 dots connected by a 3px track; done dots filled sky, current dot is a 14px clay sphere with pulse-ring), deadline countdown chip (flips to warn-soft <72h, bad-soft when overdue), linked Vercel deploy HealthDot, "open notes" ghost button.

**Ops — `app/ops/page.tsx` (health wall).** Grid `grid-cols-3 gap-5` of service tiles (`clay-card p-5`): service logo in ink-soft, HealthDot (16px), status line ("All scenarios OK" / "2 failed runs"), last-sync timestamp, sparkline of error counts (24h), and — only when degraded — an action ClayButton in module teal: "Re-run scenario", "Redeploy", "Acknowledge". Tiles sort failing-first; a failing tile gets a 2px `bad/40` inner ring and its HealthDot pulses. Header strip: big aggregate GaugeRing ("9/10 systems healthy") + kill-switch state echo.

**Money — `app/money/page.tsx`.** Top row: three StatBubble hero cards (span 4 each): MRR-ish "This month" with count-up, "Outstanding" (sum of unpaid invoices, warn-soft if >0 overdue), "Next 30d booked". Middle: revenue **bar chart** (custom SVG, 12 weeks, bars are rounded-full clay pills in money gold, hover lifts bar 2px + tooltip chip). Side: GaugeRing "collected vs invoiced %". Bottom: invoice table — each row a flat list-row inside one big `clay-card` (avoid card-grids for tables), columns: client, amount `tnum`, status pill (good/warn/bad-soft), age, and per-row agent ghost actions ("chase", "payment link").

### 2.5 Kill switch & Activity feed

**Kill switch** — bottom of dock, always visible on every screen. A physical clay rocker:

- Housing: 64×88px flat zone at dock bottom with label `AUTO` (9px uppercase, ink-faint).
- Track: 40×64px vertical `clay-well rounded-full`, ON = `bg-good-soft` with inner track tinted `good/15`, OFF = `bg-clay-3` (desaturated, not red — red is for alerts, off is "asleep").
- Knob: 32px sphere, `background: radial-gradient(circle at 35% 30%, #FFFFFF, #E8E5F4 70%)`, `shadow-clay`, embossed power glyph (10px, good-deep when ON / ink-faint when OFF).
- Interaction: click = instant (an emergency stop never confirms). Knob travels 28px with `--ease-squish` 220ms, squishing `scaleY(0.85)` mid-travel; track color cross-fades 300ms; on OFF the **mascot falls asleep everywhere** and every agent action button app-wide gets `opacity-50 saturate-50 pointer-events-none` + tooltip "Ryvlo is off".
- State is global (`AgentContext`), persisted to SQLite, checked server-side too (UI state is a mirror, not the enforcement).

**Activity / Audit — `app/activity/page.tsx`** (dock item + the Mission Control ticker). Vertical feed grouped by day. Filters row: chips per action type (email / money / scheduling / ops) + "agent vs me" + "reverted". Each ActivityRow (spec in §4) shows what Ryvlo did, why ("triggered by: invoice #1042 overdue 7d"), result, and an **Undo** button when reversible. Per-action-type toggles and caps live in `/settings` as a list of ClayToggle rows ("Email drafts — max 20/day", with a `clay-well` number stepper), but the feed page repeats a compact read-only strip of which actions are currently enabled.

---

## 3. The Ryvlo Mascot

A squashed clay blob — a super-ellipse "toy droplet" in Ryvlo violet with a face. Built as one inline SVG React component (`components/mascot/Ryvlo.tsx`) with a `state` prop; all animation is CSS classes on SVG groups. (Optional later: replace with a Rive file, same state names.)

**Anatomy (layers, back → front):**
1. `#shadow` — ellipse under body, `fill: rgba(76,66,128,0.18)`, `filter: blur(6px)` — scales opposite to the bob (body up → shadow smaller/lighter).
2. `#body` — superellipse path ~ 100×88, `fill: url(#bodyGrad)` where bodyGrad = `linear-gradient(165deg, #9D85FF 0%, #7C5CFF 55%, #6847E8 100%)`; plus an inset-style highlight: a white 40%-opacity blurred ellipse top-left ("clay sheen").
3. `#antenna` — 3px stem + 8px ball (ryvlo-300) on top, springs ±6° on state change.
4. `#eyes` — two vertical capsules (8×18, `fill #FFFFFF`, rounded), each with `transform-origin: center` for blinking.
5. `#mouth` — 16px stroke path, `stroke #FFFFFF stroke-width 3 round`, morphed per state (just swap `d`).
6. `#fx` — state-specific extras (orbit dots, pulse ring, alert brows, zzz).

**States** (drive from AgentContext: `idle | thinking | acting | alert | off`):

| State | Body | Eyes | Mouth | FX |
|---|---|---|---|---|
| `idle` | `blob-bob` 3.5s infinite | `blink` 5s infinite | small smile `M -8 0 Q 0 6 8 0` | none |
| `thinking` | bob slows to 5s, tilts `rotate(-4deg)` | look up-left (translate -2,-3) | flat `M -6 0 L 6 0` | 3 ryvlo-300 dots (4px) orbiting antenna, `think-orbit` 1.6s |
| `acting` | bob stops, leans forward `rotate(3deg) translateY(1px)` | narrowed `scaleY(0.7)` (focus) | determined `M -7 1 Q 0 4 7 1` | `pulse-ring` circle from body edge every 1.2s in ryvlo-300 |
| `alert` | body gradient cross-fades to warn (`#FFC85C→#FFB020`) or bad for errors; quick double-shake `translateX ±2px` once | wide `scaleY(1.25)` | small "o" circle r=4 | angled brow lines above eyes; antenna ball turns bad and pulses |
| `off` (kill switch) | grayscale: gradient → `#C9C5DC→#AFAACA`; bob stops | closed: capsules → 2px lines | tiny `M -4 0 L 4 0` | one floating "z" glyph fading up every 3s |

Placements: dock top 56px, chat drawer header 40px, chat capsule 28px, empty states 96px. All instances share state — when Ryvlo acts, every face in the app focuses, which is the "alive" moment.

---

## 4. Component Inventory (`components/ui/` unless noted)

| Component | Spec |
|---|---|
| **ClayCard** | `clay-card p-5` (or `p-6` for hero). Props: `depth: "raised" \| "float" \| "well"`, `tint?: ModuleKey` → adds a 44px icon squircle (`rounded-[14px] bg-{tint}-soft`, icon `text-{tint}-deep`) and an optional 3px top-edge accent pill. Hover (only if clickable): `hover:-translate-y-0.5 hover:shadow-clay-float transition duration-200`. |
| **ClayButton** | Height 44 (primary) / 36 (small). `rounded-[16px] px-5 font-display font-800 text-[14px] clay-pressable`. Primary: `bg-{module} text-white` + recipe shadows with shadow color derived from the accent (`0 6px 14px rgba(accent,0.35), inset 0 2px 3px rgba(255,255,255,0.45), inset 0 -3px 5px rgba(0,0,0,0.12)`). Ghost: `bg-clay-2 text-ink hover:bg-clay-3`. Danger: bad fill. Press = squish (see utility). |
| **ClayToggle** | Horizontal sibling of the kill switch: track 52×30 `clay-well rounded-full`, ON `bg-good-soft`, knob 24px clay sphere travels 22px with `--ease-squish` 200ms + `scaleX(1.15)` mid-flight. Label left (Inter 14px), cap stepper right where applicable. |
| **ClayInput / SearchWell** | `clay-well rounded-[16px] h-11 px-4 text-[14px] placeholder:text-ink-faint focus:ring-[3px] focus:ring-ryvlo-500/35` — inputs are always wells (you press *into* clay to type). |
| **StatBubble** | Pill `rounded-full px-3 py-1 bg-{x}-soft text-{x}-deep font-display font-800 text-[13px] tnum` with optional ▲▼ delta glyph. Hero variant: inside cards, 34px Nunito 900 number + 11px label, number uses `useCountUp` (600ms, ease-out, fires once on mount via IntersectionObserver). |
| **HealthDot** | 12px (16px on Ops wall) circle: good/warn/bad fill + `inset 0 1px 1px rgba(255,255,255,0.6)` gloss + 1.5px white ring. Degraded/bad: sibling `pulse-ring` span. Always paired with an accessible label or tooltip — never color alone. |
| **PipelineColumn** (`components/crm/`) | 300px `clay-well rounded-[24px] p-3 flex flex-col gap-3`; header flat; uses native HTML drag or `@dnd-kit` — cards animate with `transition-transform`. |
| **ChatBubble** (`components/chat/`) | Ryvlo: `bg-ryvlo-soft text-ink rounded-[18px] rounded-bl-[6px] px-4 py-3 max-w-[85%]` + tiny mascot avatar. User: `bg-clay-card recipe rounded-[18px] rounded-br-[6px]`. Action receipts render inside Ryvlo bubbles as a mini ActivityRow chip ("✓ Draft created — view"). Streaming: three 6px ryvlo-300 dots, staggered bounce 1.2s. |
| **ActivityRow** (`components/activity/`) | Flat row inside the feed card: 36px action-type squircle (module-tinted icon), then Inter 14px sentence with bold object ("Drafted follow-up to **Sarah @ Acme**"), reason line 12px ink-soft, right side: timestamp `tnum` + status pill + ghost **Undo** ClayButton (only when `reversible`). Reverted rows: `opacity-60` + "reverted" struck pill. New rows enter with `animate-fade-up`. |
| **GaugeRing** | Custom SVG donut: r=44, `stroke-width 12`, track `clay-3`, value arc in module/semantic color with `stroke-linecap="round"`, animated via `stroke-dashoffset` transition 700ms ease-out; Nunito 900 number centered. |
| **Sparkline** | Custom SVG 120×36: `polyline stroke-width 2.5 round` in module color + closed area fill at 12% opacity; last point gets a 5px glossy dot. No axes, no grid. |
| **KillSwitch** (`components/agent/`) | As specified in §2.5; reads/writes `AgentContext`. |
| **DockItem** (`components/layout/`) | As specified in §2.1. |

**Charts decision: custom SVG, no recharts.** Recharts' default geometry (thin strokes, square caps, cartesian grids, its tooltip chrome) fights the clay aesthetic and would need to be styled into submission anyway. Ryvlo's chart needs are small and fixed — sparkline, rounded bar chart, donut gauge, stage stepper — each is <80 lines of SVG and inherits the design language for free (rounded caps everywhere, clay-pill bars, tinted shadows). Revisit a library only if v2 needs zoom/brush interactions.

---

## 5. Motion

### Micro-interactions
- **Squish on press** (signature feel): every pressable uses `clay-pressable` — `scale(0.96) translateY(1px)` + shadow collapses to `clay-pressed`, 150ms `--ease-squish`. Release springs back. This single interaction carries 80% of the "toy" feel.
- **Hover lift**: clickable cards only — `-translate-y-0.5` (2px max) + shadow grows to float, 200ms ease-out. Non-clickable cards never move.
- **Count-up numbers**: hero stats animate 0→value, 600ms ease-out, once per mount; `tnum` prevents layout shift.
- **Toggle/kill-switch travel**: knob `scaleX(1.15)` squish mid-travel, 200–220ms `--ease-squish`; track color cross-fade 300ms.
- **Task complete**: checkbox well fills good, row squishes `scaleY(0.96)` once, text strikes through 200ms later.
- **Drag (kanban)**: lift → `shadow-clay-float rotate-2 scale-105`; drop → settle with one small squish.
- **List entrances**: `animate-fade-up` with 30ms stagger, capped at the first 8 items.
- **Skeletons**: `clay-2` blocks with a white shimmer band (`shimmer` 1.4s) — no spinners except inside buttons.

### Restraint rules (premium, not childish)
1. **One ambient animation per viewport** — only the mascot idles. Nothing else moves unprompted.
2. **Bounce easing (`--ease-squish`) is for presses and toggles only.** Data, charts, navigation, and modals use plain `ease-out` ≤250ms.
3. Hover lift never exceeds 2px; press scale never goes below 0.96; no rotation beyond 3° except dragged cards.
4. Semantic colors never animate continuously except a degraded HealthDot's pulse-ring (and at most that one element pulses per tile).
5. No confetti, no emoji rain — the single permitted celebration is the mascot's one-time double-bounce when onboarding completes or an overdue invoice gets paid.
6. Durations: 150ms (press) / 200–250ms (hover, toggles, fades) / 600–700ms (count-ups, gauge fills) — nothing longer.
7. All motion behind `prefers-reduced-motion` guard (already in globals.css).
8. Charts animate **once on mount**, never on data refresh — polling updates swap values silently (count-up only on >10% change).

---

### Critical Files for Implementation
- /Users/peex/Desktop/Projects/Self/Ryvlo/app/globals.css — the entire design system: `@theme` tokens, clay shadow recipe, `@utility` classes, keyframes (paste-ready block in §1.3)
- /Users/peex/Desktop/Projects/Self/Ryvlo/app/layout.tsx — Nunito/Inter via next/font, dock shell mount, AgentContext provider, chat drawer + ⌘K portals
- /Users/peex/Desktop/Projects/Self/Ryvlo/components/layout/Dock.tsx — clay dock, DockItem, mascot button, KillSwitch placement
- /Users/peex/Desktop/Projects/Self/Ryvlo/components/ui/Clay.tsx — ClayCard / ClayButton / ClayToggle / ClayInput / StatBubble / HealthDot primitives every module screen composes
- /Users/peex/Desktop/Projects/Self/Ryvlo/components/mascot/Ryvlo.tsx — layered SVG mascot with the 5 CSS-driven states (reference: /Users/peex/Desktop/Projects/Clients/Adda Office/app/globals.css for the existing @theme/keyframes conventions this extends)