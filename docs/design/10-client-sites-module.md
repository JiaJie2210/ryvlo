# Ryvlo — Client Sites Hosting Module (scope, v1)

> **Status: scope only — no implementation.** This doc specifies a future "Client Sites" feature for tracking each client's hosted website. It is written to be buildable later without re-design. It assumes the canon in `04-data-sync-design.md` (two-table-class model, mirror upserts, `sync_state` engine), `03-integrations.md` (connector auth + recommended sync paths), the existing Projects module (`app/projects/`, `projects` table), and the Ops health wall (`app/ops/`, `components/ops/data.ts`).
>
> **Hard constraint from CLAUDE.md / the brief:** v2 migrations already exist and are frozen. This module ships **only when a new `v3` migration is appended** (per `migrations.ts` rule: never edit a shipped migration, append a new one). Nothing here adds a migration before that point. dry_run stays ON; all new write-action policies ship `enabled=0`.

---

## 1. Purpose & relation to the Projects module

### Why this exists

Jie is migrating client sites **off Lovable** onto owned stacks — Cloudflare Pages/Workers or Vercel, fronted by Supabase (Postgres + RLS) for app data. The agency now *operates* these sites, so the dashboard needs a single place that answers, per client site, the three questions Lovable used to hide: **Is it up? Is it deployed? Is it healthy?** Today that signal is scattered: deployments live in the Vercel mirror (`deployments`), errors in the Sentry mirror (`error_issues`), and Supabase has no home at all (research brief C deliberately gave it no table). There is no concept of "the live website at acme.com," only "a Vercel project id glued onto a delivery project."

### Recommendation: a **new `sites` table**, not more columns on `projects`

The `projects` table is a **delivery-lifecycle** record: it moves `planned → active → review → delivered → archived` and then goes quiet. A hosted site is a **long-lived operational asset** that matters most *after* delivery, often outliving the project (retainer, maintenance, the client just keeps paying for hosting). Cramming hosting state onto `projects` would:

- force the Projects board to keep "delivered/archived" rows alive forever just to track uptime (breaks the linear-stage UX in `projectStages.ts`);
- mix two cardinalities — one project can ship **multiple** sites (marketing site + app subdomain + docs), and one site can be touched by **several** projects over time (initial build, later redesign);
- collide with the `projects.repo_path` / `vercel_project_id` / `sentry_project_slug` columns, which describe *the delivery project's* primary linkage, not *each site's* provider facts.

So: **`sites` is a new SOURCE-OF-TRUTH table** (Ryvlo owns it; sync never overwrites its identity fields), with a nullable `project_id` FK back to `projects` and a nullable `client_id` FK (a site can be linked directly to a client even when no delivery project exists). It reuses the existing mirrors rather than duplicating them:

| Signal | Source | How `sites` connects |
|---|---|---|
| Deploy state + URL | existing `deployments` mirror (Vercel) | `sites.vercel_project_id` → `deployments.project_id_vercel` (same join the Projects page already does) |
| Error rate | existing `error_issues` mirror (Sentry) | `sites.sentry_project_slug` → `error_issues.project_slug` |
| Supabase health | **new** `site_health` rows (see §3) | `sites.supabase_project_ref` |
| Uptime | **new** `site_health` rows | `sites.health_url` pinger |

This keeps CLAUDE.md #5 intact (**one system of record per number** — deploy state stays a Vercel mirror, errors stay a Sentry mirror; `sites` never re-computes them, it only *references* them) and CLAUDE.md #4 (sync never edits SOT fields — the matcher may set `sites.client_id`/`project_id` on unambiguous match, nothing else).

`projects.vercel_project_id` / `sentry_project_slug` / `repo_path` stay as-is for backward compatibility; the Projects board keeps working unchanged. A site created from a project's existing linkage simply copies those values forward as its own provider facts.

---

## 2. What the module tracks per site

One `sites` row = one deployed website the agency operates. Fields, grouped:

**Identity & ownership**
- `name` — human label ("Acme marketing site").
- `client_id` (FK, nullable), `project_id` (FK, nullable) — who it's for / which delivery project built it.
- `status` — `live | building | down | retired` (operational lifecycle, distinct from project delivery status).
- `migrated_from` — `lovable | wordpress | wix | other | new` (tracks the off-Lovable migration; defaults `lovable` for the back-catalog, `new` for fresh stacks).

**Hosting provider**
- `provider` — `cloudflare | vercel | other`.
- `vercel_project_id` — joins the `deployments` mirror (provider=`vercel`).
- `cf_account_id`, `cf_project_name` — Cloudflare Pages project / Workers script name (provider=`cloudflare`).
- `repo_path` — local repo path (mirrors `projects.repo_path` convention; used by the agent for redeploy context and by the owner to `cd` in).

**Domain · DNS · SSL**
- `domain` — the primary custom domain (`acme.com`).
- `dns_status` — `ok | pending | misconfigured | unknown` (does the domain resolve to the provider's target?).
- `ssl_status` — `active | provisioning | error | unknown` (is there a valid, non-expiring cert?).
- `ssl_expires_at` — cert NotAfter (ISO; drives an expiry warning before it lapses).
  - *Source:* Cloudflare API (zone SSL + DNS records) for CF sites; Vercel `GET /v9/projects/{id}/domains` (`verified`, `configuredBy`) for Vercel sites. See §3 for why this is mostly **agent-mediated** in v1.

**Latest deploy**
- Read-through from the `deployments` mirror — **no new column.** Latest state (`READY|ERROR|BUILDING|…`), preview URL, branch, commit, timestamp. Reuses `vercelHealth()` from `projectStages.ts`. For Cloudflare, deploy state comes from the agent-mediated CF query (no scheduled deployments mirror in v1, matching brief C's "SKIP scheduled sync for Cloudflare").

**Uptime / health check**
- `health_url` — the URL the pinger hits (defaults to `https://{domain}/`, overridable to a `/healthz`).
- Latest ping result lives in `site_health` (§3): HTTP status, latency, up/down, checked-at. The tile shows last status + a tiny 24h sparkline (custom SVG — CLAUDE.md "no chart lib").

**Supabase backend**
- `supabase_project_ref` — the project ref (`abcdxyz`), nullable (static site → no backend).
- Latest health (`ACTIVE_HEALTHY` / paused / unhealthy) from `GET /v1/projects/{ref}/health`, stored in `site_health`.
- `rls_enabled_check` — **the security-critical field.** `ok | violation | unknown`: are there any tables in the public schema with RLS **disabled**? Surfaced because shipping a Supabase app with an RLS hole exposes client data. v1 stores the last check result + count of offending tables; the *fetch* is agent-mediated (Supabase advisors API, see §4). A `violation` is a **bad** (red) health signal and raises an alert.

**Error rate**
- Read-through from `error_issues` joined on `sentry_project_slug` — unresolved count + fatal count, same shape `components/ops/data.ts` already computes for the Sentry tile. No new column.

**Derived (never stored)**
- `siteHealth(site)` — one rollup `good | warn | bad` combining deploy state, uptime, SSL expiry, RLS check, and error count. Same pattern as `serviceTiles()` in `components/ops/data.ts`. Computed in the read layer, not persisted, so it can never drift.

---

## 3. Data model additions

### 3.1 New tables (ship in a future `v3` migration — see top-of-doc constraint)

```sql
-- ===== SOURCE OF TRUTH: sites =====
-- Ryvlo owns identity/provider/domain fields; sync may only set client_id/project_id
-- on unambiguous match (CLAUDE.md #4) and never touches anything else.
CREATE TABLE sites (
  id TEXT PRIMARY KEY,                      -- crypto.randomUUID()
  name TEXT NOT NULL,
  client_id TEXT REFERENCES clients(id),
  project_id TEXT REFERENCES projects(id),
  status TEXT NOT NULL DEFAULT 'live'
    CHECK (status IN ('live','building','down','retired')),
  migrated_from TEXT NOT NULL DEFAULT 'lovable'
    CHECK (migrated_from IN ('lovable','wordpress','wix','other','new')),

  provider TEXT NOT NULL DEFAULT 'vercel'
    CHECK (provider IN ('cloudflare','vercel','other')),
  vercel_project_id TEXT,                   -- joins deployments.project_id_vercel
  cf_account_id TEXT,
  cf_project_name TEXT,                     -- CF Pages project / Workers script
  repo_path TEXT,

  domain TEXT,
  dns_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (dns_status IN ('ok','pending','misconfigured','unknown')),
  ssl_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (ssl_status IN ('active','provisioning','error','unknown')),
  ssl_expires_at TEXT,

  health_url TEXT,                          -- defaults to https://{domain}/ at create
  sentry_project_slug TEXT,                 -- joins error_issues.project_slug

  supabase_project_ref TEXT,
  rls_enabled_check TEXT NOT NULL DEFAULT 'unknown'
    CHECK (rls_enabled_check IN ('ok','violation','unknown')),
  rls_violation_count INTEGER NOT NULL DEFAULT 0,

  notes TEXT,
  deleted_at TEXT,                          -- soft delete, matches every other SOT table
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- ===== MIRROR-ish: per-site health timeseries (uptime + supabase pings) =====
-- Written by the new connectors (§3.3). Not an external-id mirror — it's
-- locally-generated samples, so a uuid PK, not an external id.
CREATE TABLE site_health (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id),
  kind TEXT NOT NULL CHECK (kind IN ('uptime','supabase')),
  ok INTEGER NOT NULL,                      -- 1 = up/healthy, 0 = down/unhealthy
  http_status INTEGER,                      -- uptime: HTTP code; supabase: NULL
  latency_ms INTEGER,
  detail TEXT,                              -- e.g. 'ACTIVE_HEALTHY' or error string (redact()'d)
  checked_at TEXT NOT NULL
);

CREATE INDEX idx_sites_open ON sites(status) WHERE deleted_at IS NULL;
CREATE INDEX idx_sites_vercel ON sites(vercel_project_id);
CREATE INDEX idx_sites_sentry ON sites(sentry_project_slug);
CREATE INDEX idx_site_health ON site_health(site_id, kind, checked_at DESC);
```

**Retention:** the nightly `_backup` job (or a sibling `_site_health_prune` `sync_state` row) trims `site_health` to the last 14 days, keeping the table tiny. The 24h sparkline reads the last N samples; the tile rollup reads only the newest row per (site, kind).

### 3.2 `sync_state` rows (added in the same `v3` migration)

Following the existing seed pattern in `migrations.ts` (all new connectors ship **disabled until configured**):

```sql
INSERT OR IGNORE INTO sync_state (source, enabled, interval_seconds, next_due_at, auth_status) VALUES
  ('uptime',   0, 300,  strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'ok'),           -- pinger; 'ok' (no token), but enabled=0 until a site has a health_url
  ('supabase', 0, 3600, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'unconfigured'); -- hourly health, brief 03 cadence
```

Cloudflare deliberately gets **no** `sync_state` row — per `03-integrations.md`, CF stays agent-mediated on demand (token scoping is the worst UX of the ten; the MCP is already connected).

### 3.3 Connectors that feed it

| Signal | Lane | Mechanism | Cadence |
|---|---|---|---|
| Vercel deploy state + URL | **already synced** | existing `deployments` mirror — `sites` only *reads* it | n/a |
| Sentry error rate | **already synced** | existing `error_issues` mirror — read via `sentry_project_slug` | n/a |
| Uptime ping | **Lane A (new)** `lib/sync/connectors/uptime.ts` | plain `fetch(health_url, {method:'HEAD'})` with timeout; one `site_health` row per live site per tick. No token. | 300s |
| Supabase health + RLS | **Lane A (new)** `lib/sync/connectors/supabase.ts` | `GET /v1/projects/{ref}/health` for each `supabase_project_ref` (token from `secrets`). RLS check via advisors (agent-mediated fallback, §4). | 3600s |
| Cloudflare DNS/SSL/deploy | **Lane B** agent-mediated | CF MCP / Management API on demand when investigating a `down`/`misconfigured` site; writes back into `sites` via the local-update tool. | on demand |
| Vercel DNS/SSL | **Lane B** (v1) | `GET /v9/projects/{id}/domains` agent-mediated; promote to Lane A in a later phase if it earns its keep | on demand |

All Lane A connectors obey the existing connector contract from `04-data-sync-design.md`: **all network I/O first, then one synchronous `db.transaction()`** applies the `site_health` upserts + any diff-detected alerts + cursor advance. The uptime connector has no cursor (stateless ping); supabase stores last-checked timestamp in `sync_state.cursor`.

**Diffed alerts** (written by the connectors, reusing the existing `alerts` table — note `alerts.kind` has NO SQL CHECK, so new kinds are added to the `AlertKind` union in `lib/db/types.ts`, per completeness-critique #4): add `site_down`, `ssl_expiring`, `rls_violation` to the union. Dedupe is automatic via the existing `idx_alerts_open_unique` partial index. Severities: `site_down` → critical, `rls_violation` → critical, `ssl_expiring` (<14 days) → warn.

### 3.4 Ops health wall integration

The Ops page (`app/ops/page.tsx`) gains a **"Client Sites" tile section** below the existing service tiles, OR a single roll-up "Sites" tile that links to `/sites`. Recommended for v1: a compact **roll-up tile** that reuses the `ServiceTile`/`GaugeRing` visual language — "5 of 6 sites healthy", failing-first, click-through to `/sites`. This keeps the Ops wall about *connectors* and delegates per-site detail to the dedicated screen. Implementation: a new `siteTiles()` / `sitesAggregate()` in a **new file `components/sites/data.ts`** (NOT `components/ops/data.ts`, which is owned by the Ops agent) mirroring the structure of `serviceTiles()`. The Ops page imports the roll-up number from there.

### 3.5 The dedicated `/sites` screen

- New route `app/sites/page.tsx` (server component, reads SQLite directly via `components/sites/data.ts`, `export const dynamic = "force-dynamic"`).
- New dock item in `components/layout/Dock.tsx` — a `Globe` lucide icon, reusing the `projects` or a new `sites` tint. (Dock is a shared file; coordinate ownership before editing it.)
- Layout: a grid of **SiteCard** tiles (claymorphism per `06-ui-clay-design.md` — compose `Clay` primitives, `clay-float`, 4-layer shadows, squish-on-press only). Each card shows: site name + client, the `siteHealth` HealthDot, domain with DNS/SSL chips, latest deploy state (reusing `vercelHealthLabel`), uptime sparkline, Supabase + RLS chip, unresolved-error count, and quick links (live URL, repo path, provider dashboard, Sentry permalink).
- A **SiteDetail** drawer/modal for the full timeseries (24h/7d uptime), deploy history (from `deployments`), and the action buttons in §4.
- An **"Unlinked / needs setup"** strip at the bottom for sites with `dns_status='misconfigured'`, `ssl_status='error'`, or `rls_enabled_check='violation'` — failing-first, same ethos as the Ops wall.

---

## 4. "Spin up new client stack" template flow

Goal: replace the Lovable "new project" button with a guided flow that clones a starter, provisions hosting + backend, and records the site — so the back-catalog migration and every new build land in `sites` automatically.

### The starter
A maintained template repo: **Next.js (App Router) + Supabase (RLS-on by default) + Cloudflare Pages/Workers _or_ Vercel**. Ships with: RLS enabled on every table in the migration template, a `/healthz` route, Sentry wired, and a `ryvlo-site.json` manifest the flow reads back to populate `sites` fields.

### Automatable vs manual

| Step | v1 verdict | Notes |
|---|---|---|
| Clone starter to `repo_path` | **automatable** (local `git clone` / degit via Bash) | deterministic; no external auth |
| Create Supabase project + apply RLS-on schema | **automatable** (Supabase Management MCP: `create_project`, `apply_migration`) | **cost confirmation required** — `create_project` is a paid resource; gate behind the owner clicking confirm |
| Create Cloudflare Pages/Vercel project | **automatable** (Vercel `deploy_to_vercel` / CF MCP) | first deploy can be one click |
| Buy/assign the custom domain | **manual** (owner approves purchase) | money action — never auto-buy; surface availability via the domains MCP, owner confirms |
| Point DNS + provision SSL | **semi** | API can add records; propagation + cert is async — flow records `dns_status='pending'` and the pinger/agent confirms `ok` later |
| Verify RLS has no holes | **automatable check, manual fix** | Supabase advisors flag disabled-RLS tables; agent reports, owner/agent fixes via migration |
| Record the site row | **automatable** | the whole point — write the `sites` row from the manifest + provisioning results |

### How Ryvlo's agent assists — **with guardrails**

Provisioning is **money- and infrastructure-capable**, so it routes through the existing gateway exactly like every other write (`lib/agent/gateway.ts`: kill switch → policy enabled → daily cap → scoped cap → money caps → currency → cooldown → recipient wall → audit row → execute). Concretely:

- **New action types** (add to the `ActionType` union in `lib/db/types.ts` and seed `action_policies` rows in the `v3` migration, all `enabled=0` per CLAUDE.md):
  - `site_provision_supabase` — `enabled=0`, `max_per_day=2`, requires cost-confirm; **prepare-only is the safer v1 default** (agent assembles the plan + manifest, owner clicks "provision" in the UI).
  - `site_provision_deploy` — `enabled=0`, `max_per_day=3`, scoped per-site.
  - `site_record` — a `local_create`-class action (create the `sites` row); can be `enabled=1` since it's purely local.
- **Domain purchase is never an agent write** — same posture as CLAUDE.md #7 (refunds prepare-only). The agent may *check availability/price* (read) and *draft* the recommendation; the owner buys.
- **Supabase secret access:** the agent never reads the `secrets` table (CLAUDE.md #6). Provisioning tokens are used by the Lane-A connector / a dedicated server route, not handed to the model. The agent triggers provisioning by calling the gateway, which holds the credential server-side.
- **dry_run honored:** while `dry_run='on'` (current default), `site_provision_*` actions log a `dry_run` audit row and do nothing real — the owner sees exactly what *would* happen first. This is the safe rollout path: ship the flow in dry_run, watch a few planned provisions, then flip.
- **RLS gate as a hard check:** a "spin up" is not marked `live` until `rls_enabled_check='ok'`. A site that would go live with an RLS violation raises a critical alert and the agent refuses to mark it live — protecting client data is non-negotiable, mirroring the recipient-wall philosophy.

### v1 reality check
v1 of the flow is **agent-assisted, owner-confirmed, mostly prepare-only**: clone + record are automated; Supabase/deploy provisioning ships behind `enabled=0` + dry_run + cost-confirm; domain stays manual. Full one-click "spin up" is a later phase, earned after the dry_run audit trail shows it behaving.

---

## 5. Phased build plan & open questions

### v1 (this module's first ship) — "see the truth about every site"
1. `v3` migration: `sites` + `site_health` tables, indexes, `uptime`/`supabase` `sync_state` rows, new `action_policies` rows (`enabled=0`), new `AlertKind`s.
2. Types in `lib/db/types.ts` (`Site`, `SiteHealth`, unions) + queries in `lib/db/queries.ts`.
3. `components/sites/data.ts` read layer (`siteTiles`, `sitesAggregate`, `siteHealth`, sparkline data) reusing the `deployments`/`error_issues` mirror joins.
4. `app/sites/page.tsx` + `SiteCard` / `SiteDetail` UI + dock item.
5. Lane-A `uptime` connector (stateless ping → `site_health` + `site_down` alerts).
6. CRUD route `app/api/sites/` (create/edit/soft-delete/link) + a "New site" modal modeled on `NewProjectModal.tsx` (provider, domain, links to project/Vercel/Sentry/Supabase).
7. Ops roll-up tile linking to `/sites`.

### v1.1 — "fill in the backend signal"
8. Lane-A `supabase` connector (health pings → `site_health`).
9. Agent-mediated RLS check (Supabase advisors) writing `rls_enabled_check` + `rls_violation` alert.
10. SSL-expiry warning (`ssl_expiring` alert) — needs the DNS/SSL fetch wired (Vercel domains API / CF agent-mediated).

### v2 — "act, don't just watch"
11. The "spin up new client stack" flow (§4): starter repo, provisioning actions behind dry_run/`enabled=0`/cost-confirm, the RLS-ok gate.
12. Cloudflare DNS/SSL/deploy agent-mediated panel in `SiteDetail`.
13. Migrate-from-Lovable checklist per site (track the back-catalog migration to completion).

### Open questions for the owner
- **Cloudflare vs Vercel default?** Which is the house stack for *new* client sites — it sets the starter template and which provisioning path gets built first. (CF Pages is cheaper at scale; Vercel deploy is already synced and one-MCP-call away.)
- **Uptime depth:** is a simple `HEAD /` pinger enough, or do you want a `/healthz` contract in the starter that also checks the DB connection? (Affects what the starter ships and what `health_url` defaults to.)
- **Supabase plan / Management API access:** confirm the PAT and whether the advisors endpoint is available on the plan, so the RLS check can be Lane-A vs agent-mediated.
- **One Sentry project per site, or shared?** Determines whether `sentry_project_slug` is 1:1 with `sites` or whether the error rollup needs an environment/tag filter.
- **Domain registrar:** where domains are bought (affects whether "check availability" can read live pricing via the domains MCP) and confirms domain purchase stays a manual owner action.
- **Provisioning autonomy ceiling:** are you ever comfortable with one-click provision (post-dry-run), or should `site_provision_*` stay prepare-only forever like refunds?
- **Retention:** 14 days of `site_health` enough for the sparkline, or do you want a longer uptime history (changes the prune policy / storage)?
```
