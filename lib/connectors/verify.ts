// Token verification — one cheap authed GET per provider. Used by the
// onboarding "Test" buttons and the settings/secrets flow. Returns a uniform
// shape; meta carries auto-discovered config (org slug, event type uri, teams)
// that later sync uses. gmail is Phase 2 → {ok:false,error:'phase 2'}.

import type { Provider } from "@/lib/db/types";
import { AuthError, HttpError } from "@/lib/connectors/http";
import { stripeGetAccount } from "@/lib/connectors/stripe";
import { calendlyMe, calendlyListEventTypes } from "@/lib/connectors/calendly";
import { vercelUser, vercelTeams } from "@/lib/connectors/vercel";
import { sentryOrganizations } from "@/lib/connectors/sentry";

export interface VerifyResult {
  ok: boolean;
  meta?: Record<string, unknown>;
  error?: string;
}

function fail(err: unknown): VerifyResult {
  if (err instanceof AuthError) return { ok: false, error: `auth failed (${err.status})` };
  if (err instanceof HttpError) return { ok: false, error: `HTTP ${err.status}` };
  return { ok: false, error: err instanceof Error ? err.message : String(err) };
}

async function verifyStripe(): Promise<VerifyResult> {
  try {
    const acct = await stripeGetAccount();
    return {
      ok: true,
      meta: {
        account_id: acct.id,
        name: acct.business_profile?.name ?? null,
        default_currency: acct.default_currency ?? null,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

async function verifyCalendly(): Promise<VerifyResult> {
  try {
    const me = await calendlyMe();
    let eventTypeUri: string | null = null;
    try {
      const types = await calendlyListEventTypes(me.uri);
      // shortest active event type — the single-use-link default (Q16)
      const active = types
        .filter((t) => t.active)
        .sort((a, b) => a.duration - b.duration);
      eventTypeUri = active[0]?.uri ?? null;
    } catch {
      /* event types optional for verify */
    }
    return {
      ok: true,
      meta: {
        user_uri: me.uri,
        organization: me.current_organization,
        email: me.email,
        default_event_type_uri: eventTypeUri,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

async function verifyVercel(): Promise<VerifyResult> {
  try {
    const u = await vercelUser();
    let teams: Array<{ id: string; slug: string }> = [];
    try {
      teams = (await vercelTeams()).map((t) => ({ id: t.id, slug: t.slug }));
    } catch {
      /* personal-scope token has no teams */
    }
    return {
      ok: true,
      meta: {
        user_id: u.user.id,
        username: u.user.username,
        teams,
        team_id: teams[0]?.id ?? null,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

async function verifySentry(): Promise<VerifyResult> {
  try {
    const orgs = await sentryOrganizations();
    return {
      ok: true,
      meta: {
        org_slug: orgs[0]?.slug ?? null,
        orgs: orgs.map((o) => ({ slug: o.slug, name: o.name })),
      },
    };
  } catch (err) {
    return fail(err);
  }
}

/** Cheap authed GET for `provider`. Never throws — failures land in `error`. */
export async function verifyProvider(provider: Provider): Promise<VerifyResult> {
  switch (provider) {
    case "stripe":
      return verifyStripe();
    case "calendly":
      return verifyCalendly();
    case "vercel":
      return verifyVercel();
    case "sentry":
      return verifySentry();
    case "gmail":
      return { ok: false, error: "phase 2" };
    default:
      return { ok: false, error: `verify not implemented for ${provider}` };
  }
}
