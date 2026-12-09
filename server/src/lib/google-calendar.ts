// A small Google Calendar API v3 client (plain fetch; the googleapis package is far larger than we need).
// Docs: https://developers.google.com/calendar/api/v3/reference/events
import { auth } from '../auth/config.js';

export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const API = process.env.GOOGLE_CALENDAR_API_BASE || 'https://www.googleapis.com/calendar/v3';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';

/** Google refused the refresh token (revoked, expired, password changed): the user has to connect again. */
export class CalendarAuthError extends Error {}

export interface GoogleEvent {
  id: string;
  status?: 'confirmed' | 'tentative' | 'cancelled';
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: { email?: string; displayName?: string; self?: boolean; responseStatus?: string }[];
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  extendedProperties?: { private?: Record<string, string> };
}

/** Marks events Cointerview created, so it only ever edits or deletes its own events. */
export const OWNER_KEY = 'cointerviewInterviewId';

export async function refreshAccessToken(refreshToken: string): Promise<{ accessToken: string; expiresAt: number }> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: auth.clientId,
      client_secret: auth.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (data.error === 'invalid_grant') throw new CalendarAuthError('Google Calendar access was revoked or expired.');
  if (!res.ok || !data.access_token) throw new Error(`Google token refresh failed (${res.status}${data.error ? `: ${data.error}` : ''})`);
  return { accessToken: data.access_token, expiresAt: Date.now() + ((data.expires_in ?? 3600) - 60) * 1000 };
}

export async function revokeToken(token: string): Promise<void> {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
}

async function call<T>(accessToken: string, method: string, path: string, body?: unknown): Promise<T | null> {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw new CalendarAuthError('Google Calendar access was revoked or expired.');
  if (res.status === 404 || res.status === 410) return null; // gone
  if (res.status === 204) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const hint = res.status === 403 && /accessNotConfigured|has not been used|disabled/i.test(text)
      ? ' The Google Calendar API is not enabled in your Google Cloud project.'
      : '';
    throw Object.assign(new Error(`Google Calendar request failed (${res.status}).${hint}`), { statusCode: 502 });
  }
  return (await res.json()) as T;
}

const cal = (calendarId: string) => `/calendars/${encodeURIComponent(calendarId)}`;

/** Events between two times, recurring events expanded. Includes cancelled ones so linked rounds can follow. */
export async function listEvents(accessToken: string, calendarId: string, timeMin: string, timeMax: string): Promise<GoogleEvent[]> {
  const events: GoogleEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({ timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime', showDeleted: 'true', maxResults: '250' });
    if (pageToken) q.set('pageToken', pageToken);
    const data = await call<{ items?: GoogleEvent[]; nextPageToken?: string }>(accessToken, 'GET', `${cal(calendarId)}/events?${q}`);
    events.push(...(data?.items ?? []));
    pageToken = data?.nextPageToken;
    if (!pageToken) break;
  }
  return events;
}

export const getEvent = (t: string, calendarId: string, id: string) =>
  call<GoogleEvent>(t, 'GET', `${cal(calendarId)}/events/${encodeURIComponent(id)}`);

export const insertEvent = (t: string, calendarId: string, event: Partial<GoogleEvent>) =>
  call<GoogleEvent>(t, 'POST', `${cal(calendarId)}/events`, event);

export const patchEvent = (t: string, calendarId: string, id: string, event: Partial<GoogleEvent>) =>
  call<GoogleEvent>(t, 'PATCH', `${cal(calendarId)}/events/${encodeURIComponent(id)}`, event);

export const deleteEvent = (t: string, calendarId: string, id: string) =>
  call<null>(t, 'DELETE', `${cal(calendarId)}/events/${encodeURIComponent(id)}`);

// ---------- reading events ----------

/** Start and end as Dates. All-day events start at midnight UTC of their date. */
export function eventTimes(e: GoogleEvent): { start: Date; end: Date; allDay: 'ALL_DAY' | 'TIMED' } | null {
  const s = e.start?.dateTime ?? e.start?.date;
  const en = e.end?.dateTime ?? e.end?.date;
  if (!s) return null;
  const start = new Date(s);
  const end = en ? new Date(en) : new Date(start.getTime() + 60 * 60 * 1000);
  return { start, end, allDay: e.start?.dateTime ? 'TIMED' : 'ALL_DAY' };
}

/** The video link: Google Meet, another conference link, or a URL in the location or description. */
export function meetingLink(e: GoogleEvent): string {
  const video = e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri;
  if (e.hangoutLink || video) return (e.hangoutLink || video)!;
  const url = `${e.location ?? ''} ${e.description ?? ''}`.match(/https?:\/\/[^\s<>"']+/);
  return url ? url[0] : '';
}

/** Other people on the invite ("Name <email>" or the email), not you. */
export function otherAttendees(e: GoogleEvent): string[] {
  return (e.attendees ?? []).filter((a) => !a.self && a.email && !a.email.endsWith('resource.calendar.google.com')).map((a) => a.displayName || a.email!);
}
