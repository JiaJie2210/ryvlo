// Calendly source sync. Cursor = ISO min_start_time floor (the start_time of
// the earliest event we still want to re-poll, so reschedules/cancellations of
// near-future events keep flowing). We fetch scheduled_events since that floor,
// hydrate the first invitee per event, then apply one transaction: upserts +
// meeting_canceled diff alert + auto-link via invitee_email. The cursor advances
// to (now - 1 day) so we always re-scan a rolling recent window.

import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { matchClientIdByEmail, raiseAlert } from "@/lib/db/queries";
import { getMeta } from "@/lib/secrets";
import { AuthError } from "@/lib/connectors/http";
import type { SyncState } from "@/lib/db/types";
import type { SyncResult } from "@/lib/sync/engine";
import {
  calendlyMe,
  calendlyListScheduledEventsSince,
  calendlyListInvitees,
  type CalendlyScheduledEvent,
  type CalendlyInvitee,
} from "@/lib/connectors/calendly";

interface CalendlyMeta {
  user_uri?: string;
}

export async function syncCalendly(state: SyncState): Promise<SyncResult> {
  // ---- network only ----
  let userUri = getMeta<CalendlyMeta>("calendly")?.user_uri;
  if (!userUri) userUri = (await calendlyMe()).uri;
  if (!userUri) throw new AuthError("calendly", "calendly: could not resolve user uri");

  // Re-scan from the cursor floor, defaulting to 30 days back on first run.
  const floor = state.cursor ?? new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const events = await calendlyListScheduledEventsSince(userUri, floor);

  const invitees = new Map<string, CalendlyInvitee | null>();
  for (const ev of events) {
    try {
      const list = await calendlyListInvitees(ev.uri);
      invitees.set(ev.uri, list[0] ?? null);
    } catch {
      invitees.set(ev.uri, null);
    }
  }

  // ---- one synchronous transaction ----
  const syncedAt = nowIso();
  let changed = 0;
  const tx = db.transaction(() => {
    for (const ev of events) changed += upsertMeeting(ev, invitees.get(ev.uri) ?? null, syncedAt);
  });
  tx();

  // Advance cursor to a rolling 1-day-back floor so future events keep refreshing.
  const newCursor = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  return { cursor: newCursor, changed };
}

function upsertMeeting(
  ev: CalendlyScheduledEvent,
  invitee: CalendlyInvitee | null,
  syncedAt: string
): number {
  const prev = db
    .prepare("SELECT status, client_id, contact_id FROM meetings WHERE calendly_uri = ?")
    .get(ev.uri) as { status: string | null; client_id: string | null; contact_id: string | null } | undefined;

  const inviteeEmail = invitee?.email ?? null;
  const clientId = prev?.client_id ?? matchClientIdByEmail(inviteeEmail);
  const contactId = prev?.contact_id ?? matchContactIdByEmail(inviteeEmail);

  db.prepare(
    `INSERT INTO meetings
       (calendly_uri, name, status, start_time, end_time, invitee_name, invitee_email,
        contact_id, client_id, location_json, reschedule_url, cancel_url, raw_json, synced_at)
     VALUES (@calendly_uri, @name, @status, @start_time, @end_time, @invitee_name, @invitee_email,
        @contact_id, @client_id, @location_json, @reschedule_url, @cancel_url, @raw_json, @synced_at)
     ON CONFLICT(calendly_uri) DO UPDATE SET
        name=excluded.name, status=excluded.status, start_time=excluded.start_time,
        end_time=excluded.end_time, invitee_name=excluded.invitee_name,
        invitee_email=excluded.invitee_email, location_json=excluded.location_json,
        reschedule_url=excluded.reschedule_url, cancel_url=excluded.cancel_url,
        raw_json=excluded.raw_json, synced_at=excluded.synced_at,
        client_id=COALESCE(meetings.client_id, excluded.client_id),
        contact_id=COALESCE(meetings.contact_id, excluded.contact_id)`
  ).run({
    calendly_uri: ev.uri,
    name: ev.name ?? null,
    status: ev.status ?? null,
    start_time: ev.start_time ?? null,
    end_time: ev.end_time ?? null,
    invitee_name: invitee?.name ?? null,
    invitee_email: inviteeEmail,
    contact_id: contactId,
    client_id: clientId,
    location_json: ev.location ? JSON.stringify(ev.location) : null,
    reschedule_url: invitee?.reschedule_url ?? null,
    cancel_url: invitee?.cancel_url ?? null,
    raw_json: JSON.stringify(ev),
    synced_at: syncedAt,
  });

  // diff alert: a previously-active meeting got canceled
  if (ev.status === "canceled" && prev && prev.status !== "canceled") {
    raiseAlert(
      "meeting_canceled",
      "warn",
      `Meeting canceled: ${ev.name ?? "event"}`,
      invitee?.name ? `with ${invitee.name}` : undefined,
      "meetings",
      ev.uri
    );
  }
  return 1;
}

function matchContactIdByEmail(email: string | null): string | null {
  if (!email) return null;
  const rows = db
    .prepare(
      "SELECT id FROM contacts WHERE lower(email) = ? AND deleted_at IS NULL"
    )
    .all(email.toLowerCase()) as Array<{ id: string }>;
  return rows.length === 1 ? rows[0].id : null;
}
