# Ryvlo — Completeness Critique (what's missing for a real daily-driver)

Verified context: `/Users/peex/Desktop/Projects/Self/Ryvlo` does not exist yet. Hook is a Tauri/Vite app (not a Next.js precedent for process lifecycle), and Adda Office's `package.json` has plain `next dev`/`next start` with **no port pinning** — so "how does Ryvlo actually run all day on a Mac that also runs client dev servers" is genuinely unaddressed, not just under-specified.

---

## Missing pieces, ranked

### 1. Day-1 onboarding flow and empty states (highest impact — the plan starts at "data exists")
All three designs assume populated tables. On first boot Jie sees: zero tokens, zero clients, a kanban with six empty troughs, and a mascot with nothing to say. Brief C says "onboarding screen = paste 7 tokens" but no screen is designed, and nothing seeds the CRM.

**Proposal:**
- `app/setup/page.tsx` — a full-screen clay checklist shown whenever `settings.onboarding_complete != '1'` (root layout redirect). One card per provider in priority order (Claude brain first, then Stripe, Gmail, Calendly, Make, Vercel, Sentry; Supabase/Apollo/PostHog collapsed under "optional"). Each card: deep link to that provider's token page (metadata already specced in `lib/secrets.ts`), paste field (a `clay-well` input), **Test button** that calls a cheap read endpoint (`GET /users/me`-style) and flips the card's HealthDot, then triggers first sync. The Claude card runs a 1-turn `query()` ("say ready") to verify `CLAUDE_CODE_OAUTH_TOKEN` works. Skippable — every card can be "later".
- **Seed import:** after first Stripe/Calendly sync, offer "Ryvlo found 14 Stripe customers and 6 Calendly invitees — import as clients/contacts?" One endpoint `POST /api/import/from-mirrors` that creates `clients`/`contacts` rows (source-tagged) from distinct customer emails/domains. This is the difference between a dead dashboard and a live one in 10 minutes.
- **Per-module empty states:** each module page renders the 96px mascot + one primary CTA when its main table is empty (CRM → "Add your first deal" + "Import from Stripe"; Ops → "Connect Make/Vercel/Sentry in Settings"; Money → "Connect Stripe"). Specify these as a `EmptyState` component in `components/ui/`.
- The setup checklist remains reachable forever as `Settings → Connections` (same component, two contexts).

### 2. Notifications — full-auto agent with zero push channel is the plan's biggest safety hole
The guardrail story is "mistakes are visible in the activity feed" — but only if he's looking at localhost:4000. An autonomous agent that sends emails at 8am while he's asleep needs a channel that reaches him.

**Proposal:** `lib/notify.ts` using zero-dependency `osascript -e 'display notification ... with title "Ryvlo"'` (works from any Node process on macOS; no permissions dance like `node-notifier`). Fire on: (a) any autonomous **send/money** action executed (not drafts), (b) `severity='critical'` alerts, (c) agent run failures, (d) "Morning brief ready", (e) auth/token failures (see #4), (f) kill-switch auto-relevant events like cap-reached. Add a `notifications` settings group (per-category toggles, quiet hours 22:00–07:00 default). Optional later channel: the agent emails a daily digest to himself via the existing SMTP lane — off by default. Clicking strategy: notifications can't deep-link reliably from osascript; acceptable — they're a "go look at Ryvlo" nudge.

### 3. Secrets storage — the designs contradict each other, and agent transcript redaction is entirely missing
Design A says `POST /api/settings/secrets` writes an "`.env.local`-style secrets store" — but env files require a process restart to take effect, which breaks the paste-token-then-test onboarding flow. Brief C says "`.env` **or** SQLite `secrets` table". Nobody decided. Worse: nothing prevents a token from entering an agent prompt, `transcript_json`, `agent_actions.input_json`, or `sync_state.last_error` (HTTP error bodies often echo auth headers).

**Proposal:**
- **Decide: SQLite `secrets` table** (`provider TEXT PK, token TEXT, created_at, last_verified_at, status`), read at call time via `lib/secrets.ts` (no restart, single backup story, onboarding "Test" works instantly). `chmod 600` on `data/` at first boot. Only `CLAUDE_CODE_OAUTH_TOKEN` stays in `.env.local` (the SDK reads it from env; document that one restart-after-set).
- Keychain (`security add-generic-password`) is the "more correct" Mac answer but adds per-read subprocess calls and a confusing first-use permission prompt — wrong trade for this user. Note it as a v2 hardening option.
- **Redaction layer:** `lib/secrets.ts` exports `redact(s: string)` that replaces any stored token value with `•••${last4}`; apply it in exactly three choke points — `agent_runs.transcript_json` writer, `agent_actions` writer in the gateway, and `sync_state.last_error` writer. The `query_db` read-only escape hatch must also deny `SELECT ... FROM secrets` (table-name blocklist).
- API: `GET /api/settings/secrets/status` returns `{provider, configured, last4, last_verified_at}` only — never the token (Design A already says this; keep it).

### 4. Token-expiry / degraded-service UX — `last_error` exists, but auth failure is not a special case
A Vercel PAT gets revoked → today's design shows a generic amber badge and exponential backoff that keeps hammering a dead token. The UI never says "go fix this token", and the agent doesn't know its tools are dead.

**Proposal:**
- Connectors classify errors: HTTP 401/403 → set `sync_state.auth_status = 'invalid'` (new column), **stop scheduling** that source (don't backoff-retry auth failures), raise alert `kind='token_invalid'` severity critical (→ macOS notification per #2), and mark the provider card in Settings with a "Reconnect" CTA deep-linking the token page.
- The per-turn agent snapshot includes degraded providers ("Vercel: token invalid since Tue") so Ryvlo says "I can't redeploy — your Vercel token needs replacing" instead of failing opaquely. The gateway returns a distinct `deny('provider_unavailable')` for actions whose provider has `auth_status='invalid'`.
- **Unblock the alerts enum:** Design A's `alerts.kind` CHECK constraint is a closed list missing `token_invalid`, `sync_stale`, `cap_reached`, `backup_failed`, `brief_ready`. Either add them now or (better) drop the CHECK on `kind` and validate in TypeScript — alert kinds will keep growing and each addition shouldn't need a migration.

### 5. Agent CRUD on Ryvlo's own data + CRM entry ergonomics — the Jarvis can send invoices but can't add a task
Design B's write-tool list is exclusively external (Gmail/Stripe/Calendly/Make/Vercel/Sentry). The `ryvlo-data` server is read-only. So "Ryvlo, add a task to chase Acme Monday" or "move the Acme deal to proposal" is impossible — fatal for a daily driver. And for Jie himself, the only specced entry path is full CRUD pages; no quick capture.

**Proposal:**
- New tool file `lib/agent/tools/crud.ts`: `create_task`, `complete_task`, `create_deal`, `update_deal_stage`, `create_client`, `create_contact`, `create_note`, `link_mirror_to_client`. All route through the same gateway (action types `local_*`, default caps high, undo = trivial: soft-delete or restore previous-values JSON). Low external risk, huge utility; this is most of what "Jarvis" means day-to-day.
- **⌘K quick-add:** the palette (Design C §2.3) gets "New deal / New task / New client" entries opening a 3-field clay modal — no page navigation for capture.
- **Email-to-lead:** in Mission Control's email rows and `/activity`, an inline "→ lead" ghost button: creates contact from sender (name/email parsed), optional client by domain, and a `lead`-stage deal titled from the subject; one route `POST /api/leads/from-email/[emailId]`. This closes the loop on the synced `emails` table, which otherwise is read-only wallpaper.

### 6. Running mode — `npm run dev` forever is not a plan, and two instances double-fire the agent
Adda Office's scripts confirm his habit is bare `next dev` (port 3000, no pinning). Ryvlo needs: survive reboots, not collide with client dev servers, and never run two schedulers (a launchd prod instance + a `next dev` instance while hacking on Ryvlo = duplicate syncs and **duplicate autonomous agent runs**).

**Proposal:**
- `package.json`: `"dev": "next dev -p 4000"`, `"start": "next start -p 4000"`, plus `"ryvlo": "next build && next start -p 4000"`.
- **launchd LaunchAgent** `~/Library/LaunchAgents/com.ryvlo.app.plist`: `RunAtLoad` + `KeepAlive`, runs `npm run start -- -p 4000` from the project dir, stdout/err → `data/logs/ryvlo.log`. Setup screen's last checklist item: "Install autostart" button that writes + `launchctl load`s the plist (and an uninstall mirror). This is the difference between "a project he runs" and "an appliance that's just on".
- **Scheduler singleton guard:** `settings` row `scheduler_owner = {pid, heartbeat_at}` updated every tick; a second process whose check sees a heartbeat <90s old stays passive and shows a "read-only: another Ryvlo is running the engine" banner. Additionally, `next dev` defaults `RYVLO_SCHEDULES=off` for agent cron runs (sync may still run if it wins the lock).
- **Sleep catch-up:** the 30s tick already self-heals sync (`next_due_at` in the past → runs). Add the same for cron-ish agent runs: on each tick, "if weekday && time between 08:00 and 12:00 && no `morning_brief` run today → run it". No missed briefs after a closed lid.

### 7. Backup **restore**, verification, and export — backups that have never been restored don't exist
Design A has nightly `db.backup()` + prune-to-14 and explicitly skips more. Missing: any restore path, any integrity check, any way to get data *out*.

**Proposal:** `Settings → Data` section: list `data/backups/*` with size/date; **Restore** button (flow: stop scheduler via the singleton lock, close DB, copy selected backup over `ryvlo.db`, reopen, re-run migrations, restart scheduler — one route `POST /api/settings/restore`); a post-backup `PRAGMA integrity_check` on the fresh copy with a `backup_failed` alert on failure; **Export** buttons producing CSV for `clients/contacts/deals/invoices/agent_actions` (his insurance against Ryvlo itself). Document the manual restore (`cp` while server stopped) in `CLAUDE.md`. Note: with secrets in SQLite (#3), backups contain tokens — `data/` stays `chmod 600` and gitignored; acceptable for localhost.

### 8. Data-disagreement policy + the "Unlinked items" inbox
The matcher ("by email domain") is one clause in Design A. Unanswered: Stripe says a customer email that matches two clients; a Calendly invitee matches nobody; Apollo and manual contacts duplicate. Without a policy, mirrors silently link wrong or not at all and the CRM rots.

**Proposal:**
- **Rule 1 — SOT never loses:** sync never updates SOT fields; mirrors only ever gain/lose `client_id`/`contact_id` links.
- **Rule 2 — link only on unambiguous match** (exactly one candidate by exact email, then unique domain). Zero or multiple → leave NULL and surface in an **"Unlinked" well** (Mission Control card + filter views in CRM/Money): "3 invoices, 1 meeting not linked to a client" with one-tap assign (which can also "create client from this"). Linking is a `local_link` audited action so agent-made links are visible/undoable.
- **Rule 3 — one system of record per number:** Money totals come from Stripe mirrors only; meetings from Calendly only; deal values from `deals` only. Write this table into `CLAUDE.md` so future Claude Code sessions don't "helpfully" cross-compute.
- Duplicate contact merge: defer; just dedupe Apollo imports by email on insert.

### 9. Soft deletes on SOT tables
Design A exposes `DELETE /api/clients/[id]` etc. with hard deletes and FK references everywhere. One fat-finger (or one agent CRUD bug once #5 lands) loses data recoverable only from last night's backup.

**Proposal:** add `deleted_at TEXT` to `clients/contacts/deals/projects/tasks/notes`; DELETE endpoints set it; all queries filter it; activity feed rows for deletes get Undo (clear `deleted_at`). Purge truly-deleted rows after 30 days in the nightly job.

### 10. Timezone correctness for caps and "today"
Design A computes daily caps with `created_at >= date('now')` and Design B with `date(created_at)=date('now')` — SQLite's `'now'` is **UTC**. In any non-UTC timezone, "today's cap" resets at the wrong hour (e.g. 8am local), and "today's meetings" on Mission Control drifts. Subtle, and it corrupts the guardrail math.

**Proposal:** one helper `lib/time.ts` → `todayBoundsUtc()` computing local-midnight bounds from the Mac's TZ (or a `settings.timezone` override), passed as parameters to every cap/today query. Ban bare `date('now')` in a `CLAUDE.md` rule. Store everything UTC ISO as designed.

### 11. Schema/spec reconciliation (small but blocks "just build it")
Cross-design inconsistencies a builder will trip on:
- **Refund prep has no home:** Design B says it "writes a prefilled pending item Jie executes from the Money page" — no such table in Design A. Proposal: no new table; Money page renders a "Prepared by Ryvlo" strip from `agent_actions WHERE action_type='stripe_refund_prep' AND status='success' AND undone_at IS NULL`, with a deep link to the Stripe dashboard refund screen and a "dismiss" (marks undone).
- **Missing tables in A's migrations:** `conversations`, `briefs`, `agent_events` (Design B needs all three). Add to the DDL. Decide `briefs` = `notes` with `kind='brief'` (Design A already allows this — pick it, drop the separate table).
- **Settings naming:** A has `settings` KV + `action_policies`; B has `agent_settings` with nested caps. Pick A's two tables; B's nested cap keys (`money_max_per_day_cents`, per-scenario retry caps) become `action_policies` columns + KV rows. The per-scenario/per-project caps (`make_retries_per_scenario_per_day`) need a scoped count — note that the cap query groups by a `scope_key` column on `agent_actions` (e.g. scenario id), which is missing from A's table. Add it.
- **Retention:** `emails`, `agent_events`, `automation_runs` grow unbounded with `raw_json` blobs. Nightly job prunes: emails > 12 months (keep linked ones), `agent_events` > 90 days, `automation_runs` > 90 days. `agent_actions` is never pruned (it's the audit record).

---

## Question bank

None of these block the build — every row has a default the implementation should hard-code behind `settings`.

| # | Question | Default | When it matters |
|---|---|---|---|
| 1 | Currency for deals/money display? | USD; per-deal `currency` column already exists | First deal entry; Money rollups |
| 2 | Timezone — Mac system TZ or fixed? | System TZ at boot, override in Settings | Cap resets, brief times, "today" (#10) |
| 3 | Morning brief / evening wrap times & days? | 08:00 / 18:30, Mon–Fri, no weekend runs | Scheduler setup |
| 4 | Brief delivery: dashboard only, +macOS notification, +self-email? | Dashboard + macOS notification; self-email off | #2 implementation |
| 5 | Which notifications push to macOS? | Critical alerts, executed sends/money actions, run failures, brief-ready; quiet hours 22:00–07:00 | `lib/notify.ts` config |
| 6 | Email FROM identity & signature? | His Gmail address; plain "— Jie" signature; configurable in Settings | First `gmail_send_email` |
| 7 | Should agent replies thread (In-Reply-To) when a thread is known? | Yes when replying to a synced email; fresh thread otherwise | Gmail tool implementation |
| 8 | Who may Ryvlo email *directly* (vs draft)? | Only contacts of `status='active'` clients; everyone else auto-downgrades to draft | Gateway allowlist (Design B has this; confirm scope) |
| 9 | May Ryvlo email **new prospects** (outbound)? | No — outbound prospecting out of v1 agent scope | Apollo/CRM ambitions later |
| 10 | Daily caps right? (emails 10/day, drafts 30/day, $5k/action, $10k/day, 3 retries/scenario, 3 redeploys/project) | Keep Design B numbers; all editable in Settings | First settings screen; gateway |
| 11 | Invoice chasing cadence and stop condition? | Chase at 3/7/14 days overdue, max 3 chases/invoice, then alert Jie | Morning brief behavior |
| 12 | Stripe live or test mode at first connect? | Live (restricted key) — safe because dry-run ships ON and money actions are toggleable | Onboarding Stripe card |
| 13 | Dry-run duration before going full-auto? | `dryRun=true` for 7 days; banner with "go live" button after | Week-1 experience |
| 14 | Does the kill switch also stop **sync**? | No — sync is read-only and keeps the dashboard honest; kill switch stops actions + agent runs only | Kill-switch wiring |
| 15 | Refund execution ever automated? | Never in v1 — prepare-only stays | Money module scope |
| 16 | Which Calendly event type for single-use links? | Auto-pick his shortest active event type; selectable in onboarding after token test | Calendly card / scheduling tool |
| 17 | Sentry org slug, Vercel team scope, Make zone+org id? | Auto-detect after token paste (`/organizations`, `/teams`, `/users/me`) and store; ask only if multiple | Onboarding Test buttons |
| 18 | Apollo: paid plan with master key? | Assume no → skip direct sync, agent-mediated on demand | CRM contact import depth |
| 19 | PostHog in v1? | Defer to v1.1 (brief C agrees) | Scope cut |
| 20 | Cloudflare in v1? | Agent-mediated on demand only; no tile on Ops wall until configured | Ops wall layout |
| 21 | Gmail: is 2FA enabled (App Password prerequisite)? | Assume yes; onboarding card shows the 2-min App Password steps with deep link, "skip — drafts only via MCP" fallback | Onboarding Gmail card |
| 22 | Run mode: launchd autostart or manual? | launchd installed from setup checklist (#6); manual `npm run ryvlo` documented | Day-2 reliability |
| 23 | Port if 4000 is taken? | Fail fast with a clear message; `RYVLO_PORT` env override | First boot collision with client work |
| 24 | Models: chat vs scheduled runs? | `sonnet` chat, `opus` morning brief (Design B); both in settings KV | Cost/quality tuning |
| 25 | Chat history retention? | Keep all conversations; archive UI later | Sidebar clutter, months in |
| 26 | Data retention (emails/events/runs mirrors)? | Prune per #11 defaults (12mo/90d/90d), audit log forever | DB size after months |
| 27 | Backup count/location; copy outside the Mac? | 14 daily in `data/backups`; rely on Time Machine; no cloud copy | Disaster recovery |
| 28 | Won deal → client conversion? | On stage→`won`: prompt "create/activate client + project?" (one-tap, not automatic) | CRM↔Projects flow |
| 29 | Pipeline stages customizable? | Fixed six from schema in v1; rename-only later | CRM kanban build |
| 30 | Remote access (phone, second Mac)? | No — localhost only; Tailscale Serve is the v2 path, note in README | Future scope; affects nothing now |
| 31 | UI language? | English | i18n never in v1 |
| 32 | Mission Control tasks source? | Manual + agent-created only; no external task sync | Task widget scope |

---

### Critical Files for Implementation
- /Users/peex/Desktop/Projects/Self/Ryvlo/app/setup/page.tsx — onboarding checklist: token paste + test + first-sync + seed import + launchd install (gaps #1, #6, #17/21 defaults)
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/secrets.ts — SQLite-backed token store, provider deep-link metadata, `redact()` applied at transcript/audit/error choke points (gap #3)
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/notify.ts — osascript macOS notifications with per-category settings and quiet hours (gap #2)
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/agent/tools/crud.ts — local SOT write tools (tasks/deals/clients/links) routed through the gateway with soft-delete undo (gaps #5, #9)
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/db/migrations.ts — reconciled schema: `secrets`, `conversations`, `agent_events`, `auth_status`/`scope_key`/`deleted_at` columns, open alert kinds, retention/prune job hooks (gaps #4, #9, #11)