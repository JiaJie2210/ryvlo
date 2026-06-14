Excellent. Now I have all the information I need. Let me compile the conventions into a concise markdown brief.

## Ryvlo Coding Conventions Brief

Based on exploration of Adda Office and Jie's existing projects, here are the conventions Ryvlo should follow:

### **Project Structure & Routing (Next.js App Router)**
- **Routes:** `app/` directory with page layout groups (e.g., `app/dashboard`, `app/sales`, `app/ops`)
- **Components:** Organized by feature domain in `components/` (e.g., `components/home/`, `components/layout/`, `components/ui/`)
- **Utilities:** `lib/` for helper functions and data logic (`lib/format.ts`, `lib/catalog.ts`, `lib/store.ts`)
- **API Routes:** `app/api/` for headless endpoints (Stripe webhooks, Gmail sync, etc.)
- **Example:** `/Users/peex/Desktop/Projects/Clients/Adda Office/app/page.tsx`

### **TypeScript & Naming**
- **Components:** PascalCase (e.g., `SectionHeading`, `ProductCard`, `HeroCards`)
- **Files:** PascalCase for components, kebab-case for utilities (e.g., `lib/cart-context.tsx`, `lib/format.ts`)
- **Path alias:** `@/*` → project root (via `tsconfig.json`); always use `@/components/`, `@/lib/`
- **Types:** Inline in same file or export from `lib/` if reused (see `type Product`, `type LeadStatus` in Hook project)

### **Tailwind v4 + CSS @theme**
- **No `tailwind.config.js`** — all theme tokens go in **`app/globals.css`** via `@theme` block
- **Design tokens in `@theme`:**
  ```css
  @theme {
    --color-brand-*: (50-950 scale)
    --color-navy: #0a1b3d
    --color-accent: #f59e0b
    --color-surface: #f6f8fb
    --radius-card: 14px
    --shadow-card: 0 1px 2px rgba(...)
    --font-sans: var(--font-inter), ui-sans-serif, ...
  }
  ```
- **Claymorphism style hints:** soft rounded cards (`rounded-card` = 14px), layered shadows (`shadow-card` → hover → `shadow-card-hover`), glassmorphism accents (`backdrop-blur`, `bg-white/10`), gradient text (`bg-clip-text text-transparent`), blurred accent blobs (pseudo-3D depth)
- **Custom utilities:** `animate-fade-up`, `no-scrollbar` (defined in globals.css with `@keyframes`)
- **clsx usage:** group conditional classes inline — `className="text-sm font-bold transition ${isActive ? 'text-brand-600' : 'text-navy/60'}"`

### **Component Patterns**
- **Server vs Client:** Default to server; client only when hooks needed (useState, useContext, event handlers)
- **Props:** Inline type definitions for simple cases, export types from `lib/` for domain objects
  ```tsx
  export function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }) { }
  ```
- **Composition:** Separate concerns — `ProductCard` uses `ProductImage`, `StarRating`, `QuickAdd` as sub-components
- **Icons:** lucide-react; import explicitly and use className for size/color (e.g., `<ArrowRight className="h-4 w-4" />`)

### **Data & State Patterns**
- **Context:** React Context (e.g., `lib/cart-context.tsx`) for shared UI state; no Redux
- **Async data:** fetch on server, pass as props; for real-time, hook into Agent SDK or polling
- **Styling data:** Plain TS maps (e.g., `lib/categories.ts` → array of objects; `components/icons.tsx` → `Record<CategoryIcon, LucideIcon>`)

### **From Hook Project (SQLite + Local AI)**
- **SQLite schema & types:** Define `type Lead`, `type Campaign` in `lib/db.ts` (mirrors schema); export and reuse in components
- **Example path:** `/Users/peex/Desktop/Projects/Self/Hook/src/lib/db.ts` — defines `LeadStatus`, `Campaign` interface
- **Query pattern:** Helper functions in `lib/db.ts` (e.g., `getCampaigns()`, `saveLead()`) that components call

### **File Path Examples for Ryvlo**
```
/Users/peex/Desktop/Projects/Self/Ryvlo/
├── app/
│   ├── layout.tsx                    # RootLayout w/ CartProvider-analog (AgentProvider?)
│   ├── page.tsx                      # Mission Control home
│   ├── sales/
│   │   ├── layout.tsx
│   │   └── page.tsx                  # CRM + sales pipeline module
│   ├── projects/page.tsx             # Projects & delivery
│   ├── ops/page.tsx                  # Ops & automation monitor
│   ├── money/page.tsx                # Money module
│   └── api/
│       ├── stripe/route.ts           # Webhook handlers
│       └── ...
├── components/
│   ├── layout/SiteChrome.tsx         # Global nav
│   ├── mission-control/
│   │   ├── TaskWidget.tsx
│   │   ├── MeetingWidget.tsx
│   │   └── AlertFeed.tsx
│   ├── sales/
│   │   ├── PipelineBoard.tsx
│   │   └── ContactCard.tsx
│   ├── ui/
│   │   ├── Card.tsx                  # Basic claymorphic card wrapper
│   │   ├── Button.tsx
│   │   └── Modal.tsx
│   └── icons.tsx                     # lucide re-exports
├── lib/
│   ├── db.ts                         # SQLite schema + query helpers
│   ├── agent.ts                      # Agent SDK wrapper (if needed)
│   ├── stripe.ts                     # Stripe API calls
│   ├── gmail.ts                      # Gmail API wrapper
│   ├── format.ts                     # formatPrice, formatDate
│   └── constants.ts                  # Routes, feature flags
├── app/globals.css                   # @theme tokens + custom utilities
├── public/                           # Static assets
├── CLAUDE.md                         # Agent rules (reference Next.js docs note)
└── AGENTS.md                         # Ryvlo-specific agent guardrails (kill switch, caps, toggles)
```

### **Key Differences for Ryvlo vs Adda Office**
- **No cart context** → replace with `AgentContext` or `SettingsContext` (kill switch state, action caps, audit mode)
- **No product catalog** → use `lib/db.ts` with SQLite queries for tasks, events, money records
- **Claymorphism 3D:** heavier use of blurred accent blobs, realistic shadows, soft rounded cards (vs flat e-commerce design)
- **Tailwind v4 @theme:** Ryvlo should adopt this immediately (Adda Office uses it; no config file needed)

### **Hard Rules (from Hook project, apply to Ryvlo)**
- Keep AI + external HTTP in Agent SDK commands; data CRUD goes through `lib/db.ts`
- All full-auto actions must have toggles in `lib/constants.ts` or `AgentContext`
- Complete audit feed logged to SQLite before any action executes
- TypeScript strict mode always on

**Reference files to mirror:**
- `/Users/peex/Desktop/Projects/Clients/Adda Office/app/globals.css` — Tailwind v4 @theme + custom keyframes
- `/Users/peex/Desktop/Projects/Clients/Adda Office/components/product/ProductCard.tsx` — Card + badge + hover pattern
- `/Users/peex/Desktop/Projects/Self/Hook/src/lib/db.ts` — SQLite types + query shape
- `/Users/peex/Desktop/Projects/Clients/Adda Office/app/page.tsx` — Section-based page composition