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
