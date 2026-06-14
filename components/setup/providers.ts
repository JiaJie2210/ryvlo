// Provider catalog for the Setup checklist + Settings → Connections. Token-page
// deep links are the exact URLs verified in docs/design/03-integrations.md.
// `source` is the sync_state source key (POST /api/sync/run {source}); `found`
// labels the count we surface after a test ("3 invoices, 1 meeting").

import type { Provider } from "@/lib/db/types";

export interface ProviderSpec {
  /** secrets/sync key */
  provider: Exclude<Provider, "make" | "supabase" | "apollo" | "posthog" | "cloudflare">;
  /** sync_state.source */
  source: string;
  label: string;
  /** module tint for the card squircle */
  tint: "money" | "ops" | "projects" | "crm";
  /** exact token-page deep link (docs/design/03) */
  tokenUrl: string;
  /** where the token lives, shown under the input */
  tokenHint: string;
  placeholder: string;
  /** one-line "what this unlocks" */
  blurb: string;
}

/** The four DIRECT-API providers wired in Phase 1 (Gmail is Phase 2, separate). */
export const PROVIDERS: ProviderSpec[] = [
  {
    provider: "stripe",
    source: "stripe",
    label: "Stripe",
    tint: "money",
    tokenUrl: "https://dashboard.stripe.com/apikeys",
    tokenHint: "Dashboard → Developers → API keys (a restricted or secret key)",
    placeholder: "sk_live_… or rk_live_…",
    blurb: "Money in one place — invoices, payments, and payment links.",
  },
  {
    provider: "calendly",
    source: "calendly",
    label: "Calendly",
    tint: "projects",
    tokenUrl: "https://calendly.com/integrations/api_webhooks",
    tokenHint: "Integrations & apps → API & webhooks → Personal Access Token",
    placeholder: "eyJ… (personal access token)",
    blurb: "Your booked meetings, and single-use scheduling links on demand.",
  },
  {
    provider: "vercel",
    source: "vercel",
    label: "Vercel",
    tint: "ops",
    tokenUrl: "https://vercel.com/account/tokens",
    tokenHint: "Account Settings → Tokens → Create",
    placeholder: "Personal access token",
    blurb: "Deploy health for every client site — and one-tap redeploys.",
  },
  {
    provider: "sentry",
    source: "sentry",
    label: "Sentry",
    tint: "ops",
    tokenUrl: "https://sentry.io/settings/account/api/auth-tokens/",
    tokenHint: "User Settings → API → User Auth Tokens (org:read, event:read/write)",
    placeholder: "sntryu_… (user auth token)",
    blurb: "Live error counts across projects, with acknowledge from here.",
  },
];

export interface SecretStatusRow {
  provider: string;
  configured: boolean;
  last4: string | null;
  status: string | null;
  last_verified_at: string | null;
}

export interface SyncStateRow {
  source: string;
  enabled: 0 | 1;
  interval_seconds: number;
  last_success_at: string | null;
  last_error: string | null;
  consecutive_failures: number;
  auth_status: "ok" | "invalid" | "unconfigured";
}
