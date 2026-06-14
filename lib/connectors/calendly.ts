// Calendly REST client (Lane A). Token (Personal Access Token) read at call
// time via lib/secrets. 401/403 → AuthError. Read path lists scheduled_events
// since the last min_start_time cursor; invitee details fetched per changed
// event. Write path creates single-use scheduling links for the agent.
//
// EXPORTS (agent gateway): calendlyCreateSingleUseLink, calendlyListEventTypes.
// Read helpers (sync engine): calendlyMe, calendlyListScheduledEventsSince,
// calendlyListInvitees.

import { httpJson, requireToken } from "@/lib/connectors/http";
import { getMeta } from "@/lib/secrets";

const BASE = "https://api.calendly.com";

function authHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${requireToken("calendly")}`,
    "Content-Type": "application/json",
  };
}

// ===== typed shapes =====

export interface CalendlyUser {
  uri: string;
  name: string;
  email: string;
  current_organization: string;
}

export interface CalendlyEventType {
  uri: string;
  name: string;
  active: boolean;
  duration: number; // minutes
  scheduling_url: string;
}

export interface CalendlyScheduledEvent {
  uri: string;
  name: string | null;
  status: string; // active|canceled
  start_time: string | null; // ISO
  end_time: string | null;
  location?: unknown;
  [k: string]: unknown;
}

export interface CalendlyInvitee {
  uri: string;
  name: string | null;
  email: string | null;
  reschedule_url: string | null;
  cancel_url: string | null;
  [k: string]: unknown;
}

interface CalendlyList<T> {
  collection: T[];
  pagination: { count: number; next_page_token: string | null };
}

// ===== read path =====

export async function calendlyMe(): Promise<CalendlyUser> {
  const res = await httpJson<{ resource: CalendlyUser }>("calendly", `${BASE}/users/me`, {
    headers: authHeaders(),
  });
  return res.resource;
}

export async function calendlyListEventTypes(userUri?: string): Promise<CalendlyEventType[]> {
  const uri = userUri ?? (await calendlyMe()).uri;
  const out: CalendlyEventType[] = [];
  let pageToken: string | null | undefined = undefined;
  for (let page = 0; page < 10; page++) {
    const res: CalendlyList<CalendlyEventType> = await httpJson<CalendlyList<CalendlyEventType>>(
      "calendly",
      `${BASE}/event_types`,
      { headers: authHeaders(), query: { user: uri, count: 100, page_token: pageToken ?? undefined } }
    );
    out.push(...res.collection);
    pageToken = res.pagination.next_page_token;
    if (!pageToken) break;
  }
  return out;
}

/**
 * Scheduled events for the user with start_time >= `minStartTime` (ISO).
 * Includes canceled ones (status filter omitted) so cancellations diff in.
 */
export async function calendlyListScheduledEventsSince(
  userUri: string,
  minStartTime: string
): Promise<CalendlyScheduledEvent[]> {
  const out: CalendlyScheduledEvent[] = [];
  let pageToken: string | null | undefined = undefined;
  for (let page = 0; page < 20; page++) {
    const res: CalendlyList<CalendlyScheduledEvent> = await httpJson<
      CalendlyList<CalendlyScheduledEvent>
    >("calendly", `${BASE}/scheduled_events`, {
      headers: authHeaders(),
      query: {
        user: userUri,
        min_start_time: minStartTime,
        count: 100,
        sort: "start_time:asc",
        page_token: pageToken ?? undefined,
      },
    });
    out.push(...res.collection);
    pageToken = res.pagination.next_page_token;
    if (!pageToken) break;
  }
  return out;
}

/** Invitees for one scheduled event (gives email / reschedule / cancel urls). */
export async function calendlyListInvitees(eventUri: string): Promise<CalendlyInvitee[]> {
  // eventUri is a full URI ending in /scheduled_events/{uuid}
  const res = await httpJson<CalendlyList<CalendlyInvitee>>(
    "calendly",
    `${eventUri}/invitees`,
    { headers: authHeaders(), query: { count: 100 } }
  );
  return res.collection;
}

// ===== write path (gateway-only callers) =====

/**
 * Single-use scheduling link for an event type (max_event_count: 1).
 * `eventTypeUri` is optional: when omitted (the Lane-B gateway call site), it
 * falls back to the default event type URI auto-discovered at token verify and
 * stored in secrets meta (the shortest active event type, Q16). Returns both
 * `booking_url` (Calendly's field) and a `bookingUrl` alias for callers.
 */
export async function calendlyCreateSingleUseLink(
  eventTypeUri?: string
): Promise<{ booking_url: string; bookingUrl: string; owner: string }> {
  const uri =
    eventTypeUri ??
    getMeta<{ default_event_type_uri?: string | null }>("calendly")?.default_event_type_uri ??
    undefined;
  if (!uri) {
    throw new Error(
      "calendly: no event type URI provided and no default configured (verify the token first)"
    );
  }
  const res = await httpJson<{ resource: { booking_url: string; owner: string } }>(
    "calendly",
    `${BASE}/scheduling_links`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ owner: uri, owner_type: "EventType", max_event_count: 1 }),
    }
  );
  return { ...res.resource, bookingUrl: res.resource.booking_url };
}
