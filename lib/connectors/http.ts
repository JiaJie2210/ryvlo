// Shared HTTP plumbing for the REST connectors (Lane A) — typed errors, query
// building, Stripe-style form encoding. Tokens are read by each connector at
// call time via lib/secrets; this module never logs or stores them.
// 401/403 → AuthError (engine flips auth_status='invalid' and stops scheduling,
// completeness critique #4). Everything else non-2xx → HttpError (backoff path).

import type { Provider } from "@/lib/db/types";
import { getToken } from "@/lib/secrets";

export class AuthError extends Error {
  readonly provider: Provider;
  readonly status: number;
  constructor(provider: Provider, message: string, status = 401) {
    super(message);
    this.name = "AuthError";
    this.provider = provider;
    this.status = status;
  }
}

export class HttpError extends Error {
  readonly provider: Provider;
  readonly status: number;
  readonly body: string;
  constructor(provider: Provider, status: number, body: string, path: string) {
    super(`${provider} HTTP ${status} on ${path}: ${body}`);
    this.name = "HttpError";
    this.provider = provider;
    this.status = status;
    this.body = body;
  }
}

/** Token for `provider`, read at call time. Missing/invalid-marked → AuthError. */
export function requireToken(provider: Provider): string {
  const token = getToken(provider);
  if (!token) throw new AuthError(provider, `${provider}: no valid token configured`);
  return token;
}

export type QueryValue = string | number | boolean | undefined | Array<string | number>;

export interface HttpOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  query?: Record<string, QueryValue>;
  timeoutMs?: number;
}

/** Fetch + parse JSON, returning response headers too (Sentry Link pagination). */
export async function httpRequest<T>(
  provider: Provider,
  url: string,
  opts: HttpOptions = {}
): Promise<{ data: T; headers: Headers }> {
  const u = new URL(url);
  if (opts.query) {
    for (const [key, value] of Object.entries(opts.query)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) for (const v of value) u.searchParams.append(key, String(v));
      else u.searchParams.append(key, String(value));
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30_000);
  let res: Response;
  try {
    res = await fetch(u.toString(), {
      method: opts.method ?? "GET",
      headers: opts.headers,
      body: opts.body,
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (err) {
    throw new Error(
      `${provider}: network error on ${u.pathname} — ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  if (res.status === 401 || res.status === 403) {
    throw new AuthError(provider, `${provider} auth failed (${res.status}) on ${u.pathname}`, res.status);
  }
  if (!res.ok) {
    throw new HttpError(provider, res.status, text.slice(0, 300), u.pathname);
  }
  return { data: (text ? (JSON.parse(text) as T) : (null as T)), headers: res.headers };
}

export async function httpJson<T>(provider: Provider, url: string, opts: HttpOptions = {}): Promise<T> {
  return (await httpRequest<T>(provider, url, opts)).data;
}

/** Stripe-style application/x-www-form-urlencoded encoding with nested keys. */
export function formEncode(params: Record<string, unknown>): string {
  const pairs: string[] = [];
  const walk = (key: string, value: unknown): void => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(`${key}[${i}]`, v));
    } else if (typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(`${key}[${k}]`, v);
    } else {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  };
  for (const [k, v] of Object.entries(params)) walk(k, v);
  return pairs.join("&");
}
