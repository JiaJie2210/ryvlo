/**
 * Minimal single-user session auth for Ryvlo.
 *
 * WHY: Ryvlo holds your API tokens and runs a money-capable agent. Once it is
 * reachable beyond localhost (Tailscale), every request must carry a valid
 * session. This module is edge-safe (Web Crypto only, NO database import) so it
 * can run inside middleware. The passcode itself is checked in the Node-runtime
 * login route (which reads the hash from SQLite); middleware only verifies the
 * HMAC-signed session cookie using RYVLO_AUTH_SECRET.
 */

export const SESSION_COOKIE = "ryvlo_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const encoder = new TextEncoder();

function authSecret(): string | null {
  const s = process.env.RYVLO_AUTH_SECRET;
  return s && s.length >= 16 ? s : null;
}

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return b64url(new Uint8Array(sig));
}

/** Constant-time string comparison (avoids leaking match length via timing). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Mint a signed session token: `v1.<issuedAtMs>.<hmac>`. */
export async function signSession(): Promise<string> {
  const secret = authSecret();
  if (!secret) throw new Error("RYVLO_AUTH_SECRET is not set");
  const payload = `v1.${Date.now()}`;
  const sig = await hmac(payload, secret);
  return `${payload}.${sig}`;
}

/** Verify a session token's signature and freshness. Fails closed. */
export async function verifySession(token: string | undefined | null): Promise<boolean> {
  const secret = authSecret();
  if (!secret || !token) return false;
  const lastDot = token.lastIndexOf(".");
  if (lastDot <= 0) return false;
  const payload = token.slice(0, lastDot);
  const sig = token.slice(lastDot + 1);
  const expected = await hmac(payload, secret);
  if (!safeEqual(sig, expected)) return false;
  const issuedAt = Number(payload.split(".")[1]);
  if (!Number.isFinite(issuedAt)) return false;
  return Date.now() - issuedAt < SESSION_TTL_MS;
}

export const SESSION_MAX_AGE_SECONDS = Math.floor(SESSION_TTL_MS / 1000);

/* ============================ security headers ============================ */

/**
 * Defense-in-depth response headers, applied to every proxied response. This is
 * a private, single-user app served only over a Tailnet — it embeds nothing and
 * is embedded by nothing, so the policy is deliberately strict.
 *
 * CSP notes:
 *  - `default-src 'self'`: only same-origin by default.
 *  - `style-src` needs `'unsafe-inline'`: Next.js + Tailwind v4 inject inline
 *    <style> blocks and the font-variable style attributes on <html>; there is
 *    no nonce plumbed through the framework here, so inline styles must be
 *    allowed. This is style-only — scripts stay nonce-free-but-self-only below.
 *  - fonts: next/font self-hosts under /_next, but we also allow Google Fonts
 *    origins (per spec) so a future switch to <link> fonts can't silently break.
 *  - `connect-src 'self'`: covers the SSE chat stream (same-origin EventSource).
 *  - `frame-ancestors 'none'` + X-Frame-Options DENY: never embeddable.
 */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' https://fonts.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  // Next.js App Router streams RSC "flight" data via inline
  // <script>self.__next_f.push(...)</script> tags. Blocking inline scripts cuts
  // that stream → hydration fails ("Connection closed") → NOTHING is interactive
  // (login, chat, every button). A per-request nonce can't cover the statically
  // prerendered /login page, so 'unsafe-inline' is the correct trade here:
  // single-user, private-Tailnet app, no third-party/multi-user content, and
  // agent-surfaced untrusted text is wrapped (<untrusted>), never executed.
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
].join("; ");

/** Set the hardened header bundle on a Headers object (mutates + returns it). */
export function applySecurityHeaders(headers: Headers, isHttps: boolean): Headers {
  headers.set("Content-Security-Policy", CSP);
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  // Minimal permissions: this app uses none of these powerful features.
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  );
  // Only assert HSTS when actually on HTTPS (Tailscale serve). Never on plain
  // http://localhost, where it would wrongly pin the origin to TLS.
  if (isHttps) {
    headers.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  return headers;
}

/* ============================ origin / CSRF check ============================ */

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function hostFromUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * CSRF defense-in-depth: a state-changing request must originate from the same
 * host it targets. We trust the Origin header (sent by browsers on cross-site
 * POST/PUT/PATCH/DELETE), falling back to Referer. GET/HEAD and same-origin
 * requests pass; a mismatching cross-site Origin is rejected.
 *
 * Returns `true` when the request is allowed. Edge-safe (Headers only, no DB).
 * The session cookie is SameSite=Lax, so this is belt-and-suspenders — but it
 * also blocks a hostile page from POST-ing via a CORS-simple form.
 */
export function isAllowedOrigin(
  method: string,
  reqHeaders: Headers,
): boolean {
  if (!MUTATING_METHODS.has(method.toUpperCase())) return true;

  // The host the request is actually hitting (proxy-aware).
  const targetHost = (
    reqHeaders.get("x-forwarded-host") ??
    reqHeaders.get("host") ??
    ""
  ).toLowerCase();
  if (!targetHost) return false; // no host to compare against → fail closed

  const originHost = hostFromUrl(reqHeaders.get("origin"));
  if (originHost !== null) return originHost === targetHost;

  // Some clients omit Origin on same-origin requests; fall back to Referer.
  const refererHost = hostFromUrl(reqHeaders.get("referer"));
  if (refererHost !== null) return refererHost === targetHost;

  // Neither header present (e.g. a non-browser client on the tailnet, or a
  // server-side fetch). Browsers always send Origin on cross-site mutations, so
  // the absence of both is treated as same-origin/trusted within the tailnet.
  return true;
}
