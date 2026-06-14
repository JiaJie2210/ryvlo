# Ryvlo security

Ryvlo holds your API tokens and runs a money-capable agent. Treat it like a
password manager that can also spend money. This page explains the lock and how
to rotate the keys behind it. Full design + audit: `docs/design/11-security.md`.

## The golden rule

**Never expose Ryvlo to the public internet.** It is designed for a private
[Tailscale](https://tailscale.com) tailnet only (see `docs/REMOTE-ACCESS.md`).
Do **not** `tailscale funnel` it, port-forward it, or host it on Vercel/any
public host. The passcode is sized for a private network, not the open web.

## How the gate works

Every request — every page, every API — is blocked unless it carries a valid
session cookie. The wall is `proxy.ts` (Next.js middleware) + `lib/auth.ts`:

- **Login** (`/login`): enter your passcode. On success you get an
  **HMAC-signed, httpOnly** session cookie, valid **30 days**.
- The cookie is signed with `RYVLO_AUTH_SECRET` (in `.env.local`, git-ignored).
  The **passcode hash** (SHA-256) lives in the local SQLite `settings` table.
  Neither the secret nor the passcode is ever committed or logged.
- **Brute-force protection:** 5 wrong attempts in 15 minutes locks login for
  15 minutes (HTTP 429). A correct passcode clears the streak.
- **Defense-in-depth headers** on every response: a strict Content-Security-
  Policy, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, a minimal
  Permissions-Policy, and HSTS when served over HTTPS.
- **CSRF check:** state-changing requests (POST/PATCH/DELETE) from a different
  origin are rejected. Reads and the live chat stream are never affected.

## Sign out / lock now

- **Settings → Security → Sign out** clears this device's session. The passcode
  is then required to get back in. (Sessions also expire on their own after
  30 days.)
- Signing out is per-device. To lock **all** devices at once, rotate the session
  secret (below).

## Change your passcode

**Settings → Security → Change passcode.** Enter the current passcode and a new
one (min 6 characters). Existing sessions stay valid — to also kick other
devices, rotate `RYVLO_AUTH_SECRET`.

If you ever forget the passcode: stop Ryvlo and clear the stored hash, then the
next visit to `/login` will let you set a new one:

```bash
sqlite3 data/ryvlo.db "DELETE FROM settings WHERE key = 'auth_passcode_hash';"
```

## Rotate the session secret (force re-login everywhere)

The session secret signs every cookie. Rotating it instantly invalidates all
existing sessions on all devices.

```bash
# 1. generate a new strong secret
openssl rand -base64 48

# 2. set it in .env.local (git-ignored), replacing the old value
#    RYVLO_AUTH_SECRET=<the new value>

# 3. restart Ryvlo (launchd will restart it, or: npm run ryvlo)
```

Everyone (including you) must log in again with the passcode. Use this if a
device is lost or you suspect the secret leaked.

## Rotate a provider token (Stripe, etc.)

Connection tokens live in the SQLite `secrets` table, never in env or git.
Replace one in **Settings → Connections** (re-enter the token, "Test"). No agent
tool can read the `secrets` table, and every log writer runs `redact()` so a
token can never land in a transcript, audit row, or error string.

## If something looks wrong

- Unexpected failed-attempt count in **Settings → Security** → someone is
  guessing the passcode. Change it and rotate the secret.
- Confirm Ryvlo is still tailnet-only: it must **not** be reachable from a device
  that is not on your tailnet. If it is, you've exposed it — fix that first.
