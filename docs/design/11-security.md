# 11 — Security hardening (phone-reachable app)

Ryvlo is now reachable from the owner's phone over a private Tailscale network.
It holds API tokens and runs a money-capable agent, so the auth gate must be
production-grade. This file is the design canon + audit for that hardening.

Owned files: `proxy.ts`, `lib/auth.ts`, `lib/security.ts`,
`app/api/auth/{login,logout,change-passcode}/route.ts`,
`components/security/SecuritySection.tsx`, `SECURITY.md`.

---

## 1. Threat model

- **Network:** tailnet-only (private, encrypted, device-scoped). Never public —
  see `docs/REMOTE-ACCESS.md`. The passcode is sized for a private tailnet, not
  the open internet.
- **What we protect:** the SQLite token store (`secrets`), the agent's
  subscription auth, and every mutating route (CRM/money/agent actions).
- **Primary control:** an HMAC-signed `httpOnly` session cookie enforced on
  every route + API by `proxy.ts`. Everything below is defense-in-depth on top.

## 2. The auth gate (unchanged invariant, restated)

`proxy.ts` runs in middleware (edge runtime). It:

1. Runs the **origin/CSRF check** first (see §4) — a cross-site mutation is
   rejected with **403** before anything else.
2. Lets **PUBLIC paths** bypass the *session* check only (headers + origin check
   still apply).
3. For everything else, verifies the session cookie via
   `verifySession()` (HMAC over `RYVLO_AUTH_SECRET`, 30-day freshness, fail
   closed). Pages → **307** redirect to `/login?next=…`; APIs → **401**.

`lib/auth.ts` is **edge-safe**: Web Crypto only, **no DB import** (verified by
grep). The passcode hash lives in `settings.auth_passcode_hash` and is only ever
read in Node-runtime routes, never in middleware.

### PUBLIC paths — exhaustive list + justification

| Pattern | Why it's safe to skip the *session* check |
|---|---|
| `^/login(?:/\|$)` | The login screen itself; gating it would create a redirect loop. Renders no app data. |
| `^/api/auth/` | login / logout / status / change-passcode. `login` self-rate-limits; `change-passcode` re-verifies the session **inside** the route (anon → 401); `logout` only clears a cookie; `status` returns booleans only. |
| `^/_next/` | Framework build output (JS/CSS chunks). No app data, no DB. |
| `^/favicon\.ico$` | Icon. |
| `\.(svg\|png\|jpg\|jpeg\|gif\|ico\|webp\|txt\|woff2?)$` | Static asset files. No app data. |

No application route, no data API, and no agent/scheduler endpoint is public.
The matcher `/((?!_next/static|_next/image|favicon.ico).*)` only excludes static
build assets from middleware entirely (perf) — those carry no app data.

**Note on `/api/auth/change-passcode`:** because it is under the public `/api/auth/`
prefix, it does **not** rely on the proxy for protection. It calls
`verifySession()` on the request's own cookie and returns **401** when absent.
Confirmed by smoke test (anon POST → 401; authed POST → 200).

## 3. Security response headers (`applySecurityHeaders`)

Applied to **every** response the proxy returns (pages, redirects, 401s, 403s).

| Header | Value | Rationale |
|---|---|---|
| `Content-Security-Policy` | see below | Lock script/style/connect to self. |
| `X-Frame-Options` | `DENY` | Private single-user app — never embedded. |
| `X-Content-Type-Options` | `nosniff` | No MIME sniffing. |
| `Referrer-Policy` | `no-referrer` | Never leak URLs (which can carry ids). |
| `Cross-Origin-Opener-Policy` | `same-origin` | Isolate the browsing context. |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()` | App uses none of these. |
| `Strict-Transport-Security` | `max-age=15552000; includeSubDomains` | **Only when HTTPS** (Tailscale serve). Never on plain `http://localhost`, where it would wrongly pin TLS. |

CSP:
```
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none';
form-action 'self'; img-src 'self' data: blob:;
font-src 'self' https://fonts.gstatic.com;
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
script-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self' blob:
```

Justifications for the loosened bits (kept minimal):
- **`style-src 'unsafe-inline'`** — required. Next.js App Router + Tailwind v4
  emit inline `<style>` blocks and set font-variable style attributes on
  `<html>`; no nonce is plumbed through the framework here. **Style only** — it
  does NOT apply to scripts.
- **`script-src 'self'`** — App Router hydration scripts are external chunks
  under `/_next`; we deliberately do **not** add `'unsafe-inline'` for scripts.
- **`connect-src 'self'`** — covers the SSE chat stream (`EventSource` is
  same-origin), so streaming is unaffected.
- **fonts: Google origins allowed** — `next/font` self-hosts under `/_next`, so
  at runtime nothing is fetched from Google; the `fonts.gstatic.com` /
  `fonts.googleapis.com` allowances are future-proofing per spec and verified
  not to break the current self-hosted fonts.

Verified live: SSE chat, fonts, and inline Tailwind styles all render with CSP
on; headers present on `/login` (smoke test §7 below).

## 4. Origin / CSRF defense-in-depth (`isAllowedOrigin`)

State-changing methods (`POST/PUT/PATCH/DELETE`) must originate from the host
they target. Checked in `proxy.ts` **before** the session check.

- Compares `Origin` (browser-sent on cross-site mutations) — falling back to
  `Referer` — against `x-forwarded-host` / `host`.
- **GET/HEAD are never blocked** → reads and the SSE stream are unaffected.
- A mismatching cross-site `Origin` → **403**.
- Both headers absent (non-browser tailnet client / server fetch) → allowed:
  browsers always send `Origin` on cross-site mutations, so absence is treated
  as same-origin within the trusted tailnet.

This complements the `SameSite=Lax` cookie: even a same-site sub-path or a
CORS-simple form POST from a hostile page is rejected. Same-origin requests
(including the Tailscale host, which becomes the `Host`) pass.

## 5. Rate-limit / lockout (`lib/security.ts` + login route)

Backed by the `auth_attempts` table (migration v2: `id, at, ok`). **Node-runtime
only** (imports the DB); never touched by middleware.

- Every **verify** attempt is logged (`recordAttempt`). The first-run
  *create-passcode* path is exempt (nothing to brute-force).
- **`MAX_FAILS = 5`** failures inside **`WINDOW_MS = 15 min`** → locked for
  **`LOCK_MS = 15 min`** from the most recent failure. Locked responses are
  **429** with a `Retry-After` (seconds) header.
- A **successful** login records `ok=1`, which floors the failure count going
  forward (the streak resets). An *active* lock still holds for its full window
  — a lucky mid-spree guess can't instantly reset a lockout.
- Old rows pruned (>24 h) on every call, so the table never grows unbounded.

Verified live (smoke §10): 5 wrong attempts decrement `attemptsRemaining`
4→0, the 6th returns `429 {retryAfterSeconds:900}` + `Retry-After: 900`, and a
correct passcode *during* the lock still returns 429.

## 6. Cookie hardening

Set in the login route, cleared identically in logout:
`httpOnly` + `sameSite=lax` + `secure` (only when the request is HTTPS) +
`path=/` + `maxAge` 30 days. Verified live:
`ryvlo_session=…; Path=/; Max-Age=2592000; HttpOnly; SameSite=lax`
(`Secure` correctly absent on plain http; present under Tailscale HTTPS).

## 7. Audit results

- **No route bypasses the gate.** PUBLIC list above is exhaustive and each entry
  justified; `change-passcode` self-checks the session. Smoke test: unauth
  `/money` → 307 `/login`, unauth `/api/today` → 401, unauth
  `POST /api/settings/kill` → 401.
- **Secrets never enter logs.** No `console.*` in any owned file (grep). The
  app-wide log writers already apply `redact()` (`lib/secrets.ts`); this work
  added no new log sinks and logs no passcode (we store/compare only the
  SHA-256 hash, never the plaintext).
- **Cookie** is `httpOnly` + `sameSite=lax` + `secure`-when-https (verified).
- **tsc clean** for all owned files; full project `tsc --noEmit` = 0 errors;
  `npm run build` green; `gateway-test` 8/8.

## 8. Known limits / future work

- Lockout is global (single-user app), not per-IP — correct here; a tailnet has
  no untrusted IPs and there is exactly one user.
- Passcode hashing is plain SHA-256 (fast). Acceptable for a ≥6-char passcode
  behind a tailnet + lockout; if Ryvlo ever moved toward a public surface,
  upgrade to a slow KDF (scrypt/argon2) — but the standing rule is **never
  expose Ryvlo publicly**.
- Changing the passcode does **not** invalidate existing sessions (they're
  signed by `RYVLO_AUTH_SECRET`, not the passcode). To force re-login on all
  devices, rotate `RYVLO_AUTH_SECRET` — documented in `SECURITY.md`.
