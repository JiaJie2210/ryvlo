# Ryvlo — always-on + private remote access

Ryvlo holds your API tokens and runs a money-capable agent, so it must **never**
be on the public internet. This setup keeps it **private to your own devices**
while letting you reach it from your phone anywhere.

The model: **always-on on your Mac (launchd) + a passcode login + Tailscale**
(a private network only your devices can see). Cost: **$0**.

---

## 1. Always-on (run once)

```bash
cd ~/Desktop/Projects/Self/Ryvlo
bash scripts/install-autostart.sh
```

This builds Ryvlo and installs a launchd agent that starts it now, on every
login, and restarts it if it crashes. It runs under `caffeinate` to keep the Mac
awake so it stays reachable.

- Logs: `data/logs/ryvlo.{out,err}.log`
- **Keep your Mac logged in** (not just awake) — the agent reads your Claude
  subscription login from the Keychain, which is only available in your session.
- Remove any time: `bash scripts/uninstall-autostart.sh`

## 2. Passcode (first visit)

Open `http://localhost:4000` once. You'll be asked to **create a passcode**.
That passcode is required on every device, every time the session expires
(30 days). This is the lock that protects your keys and agent.

> The session secret lives in `.env.local` (`RYVLO_AUTH_SECRET`, git-ignored).
> The passcode hash lives in the local database. Neither is ever committed.

## 3. Private remote access with Tailscale

[Tailscale](https://tailscale.com) puts your devices on a private encrypted
network. Nobody outside it can reach Ryvlo.

1. **Mac:** install + sign in
   ```bash
   brew install --cask tailscale
   # open Tailscale, sign in (Google/GitHub/email). Note your Mac's name, e.g. "jies-mac".
   ```
2. **Phone:** install the Tailscale app, sign in with the **same account**.
3. From your phone's browser, visit:
   ```
   http://jies-mac:4000        (your Mac's Tailscale name)
   ```
   Enter your passcode — you're in. Only your devices can reach this address.

### Nicer: HTTPS + a clean hostname (optional)
```bash
tailscale serve --bg 4000
```
Now Ryvlo is at `https://jies-mac.<your-tailnet>.ts.net` (valid HTTPS, still
private to your tailnet). The HTTPS cookie is more robust than plain http.

## 4. Your `ryvlo` domain (later)

Two private-safe options once you want to type your own domain instead of the
`.ts.net` name:

- **Tailscale + custom domain:** point a DNS record at your Tailscale setup, or
  use Tailscale's HTTPS hostname behind your domain. Still tailnet-only.
- **Funnel (only if you ever want it public):** `tailscale funnel` exposes it to
  the public internet. **Do not do this** for Ryvlo unless you've added stronger
  auth — the passcode is fine for your private tailnet, not for the open web.

---

## What NOT to do
- ❌ Don't put Ryvlo on Vercel/public hosting — it holds your keys and the
  agent's subscription auth only works on your Mac.
- ❌ Don't `tailscale funnel` / open a public port to it.
- ❌ Don't disable the passcode gate.
