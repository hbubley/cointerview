// Google Calendar sync for one user.
//
//   Pull: events from the connected calendar are shown on the Calendar view; any event can become a round
//         ("import"). A linked round follows its event: time and length update, and a cancelled event marks the
//         round CANCELLED_IN_GOOGLE instead of deleting it.
//   Push: rounds created in Cointerview can be added to Google Calendar; later edits and deletes follow. Only
//         events Cointerview created (marked with OWNER_KEY) are ever changed or deleted; imported events, which
//         usually belong to a recruiter, are read-only.
import { prisma } from '../db.js';
import { auth } from '../auth/config.js';
import { decrypt, encrypt, encryptionConfigured } from '../lib/crypto.js';
import {
  CalendarAuthError,
  deleteEvent,
  eventTimes,
  getEvent,
  insertEvent,
  listEvents,
  meetingLink,
  otherAttendees,
  OWNER_KEY,
  patchEvent,
  refreshAccessToken,
  revokeToken,
  type GoogleEvent,
} from '../lib/google-calendar.js';
import { httpError } from '../types.js';

/** NOT_CONNECTED / CONNECTED / NEEDS_RECONNECT, or UNAVAILABLE when the server isn't set up for it. */
export type CalendarStatus = 'UNAVAILABLE' | 'NOT_CONNECTED' | 'CONNECTED' | 'NEEDS_RECONNECT';

export const calendarAvailable = (): boolean => auth.mode === 'GOOGLE' && encryptionConfigured();

export async function calendarStatus(userId: string) {
  if (!calendarAvailable()) return { status: 'UNAVAILABLE' as CalendarStatus };
  const c = await prisma.calendarConnection.findUnique({ where: { userId } });
  if (!c) return { status: 'NOT_CONNECTED' as CalendarStatus };
  return {
    status: c.status as CalendarStatus,
    googleEmail: c.googleEmail,
    calendarId: c.calendarId,
    lastSyncedAt: c.lastSyncedAt?.toISOString() ?? null,
    lastError: c.lastError,
  };
}

export async function saveConnection(userId: string, { googleEmail, refreshToken, scope }: { googleEmail: string; refreshToken: string; scope: string }) {
  const data = { googleEmail, refreshTokenEnc: encrypt(refreshToken), scope, status: 'CONNECTED' as const, lastError: null, connectedAt: new Date() };
  await prisma.calendarConnection.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  tokens.delete(userId);
}

/** Revoke Google's access, forget the token, and unlink rounds (the events and rounds themselves stay). */
export async function disconnect(userId: string): Promise<void> {
  const c = await prisma.calendarConnection.findUnique({ where: { userId } });
  if (!c) return;
  await revokeToken(decrypt(c.refreshTokenEnc));
  await prisma.$transaction([
    prisma.interview.updateMany({ where: { userId }, data: { googleEventId: null, googleCalendarId: null, calendarState: 'NOT_LINKED' } }),
    prisma.calendarConnection.delete({ where: { userId } }),
  ]);
  tokens.delete(userId);
}

// ---------- access tokens (in memory, refreshed when expired) ----------

const tokens = new Map<string, { accessToken: string; expiresAt: number }>();

async function session(userId: string): Promise<{ token: string; calendarId: string }> {
  if (!calendarAvailable()) throw httpError(400, 'Google Calendar is not set up on this server.');
  const c = await prisma.calendarConnection.findUnique({ where: { userId } });
  if (!c) throw httpError(400, 'Connect Google Calendar first.');
  if (c.status === 'NEEDS_RECONNECT') throw httpError(409, 'Reconnect Google Calendar: Google no longer accepts the saved access.');
  const cached = tokens.get(userId);
  if (cached && cached.expiresAt > Date.now()) return { token: cached.accessToken, calendarId: c.calendarId };
  try {
    const fresh = await refreshAccessToken(decrypt(c.refreshTokenEnc));
    tokens.set(userId, fresh);
    return { token: fresh.accessToken, calendarId: c.calendarId };
  } catch (err) {
    if (err instanceof CalendarAuthError) await markNeedsReconnect(userId, err.message);
    throw err instanceof CalendarAuthError ? httpError(409, 'Reconnect Google Calendar: Google no longer accepts the saved access.') : err;
  }
}

async function markNeedsReconnect(userId: string, reason: string) {
  tokens.delete(userId);
  await prisma.calendarConnection.updateMany({ where: { userId }, data: { status: 'NEEDS_RECONNECT', lastError: reason } });
}

/** Run a Calendar API call; if Google says the access is gone, mark the connection and ask to reconnect. */
async function withCalendar<T>(userId: string, fn: (token: string, calendarId: string) => Promise<T>): Promise<T> {
  const { token, calendarId } = await session(userId);
  try {
    return await fn(token, calendarId);
  } catch (err) {
    if (err instanceof CalendarAuthError) {
      await markNeedsReconnect(userId, err.message);
      throw httpError(409, 'Reconnect Google Calendar: Google no longer accepts the saved access.');
    }
    throw err;
  }
}

// ---------- pull ----------

/** Words that suggest an event is an interview. */
const INTERVIEW_WORDS = /\b(interview|screen(ing)?|onsite|on-site|hiring manager|recruiter|technical|system design|coding|panel|loop|final round|chat with|meet (the )?team)\b/i;

export interface CalendarEventView {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: 'ALL_DAY' | 'TIMED';
  link: string;
  location: string;
  attendees: string[];
  htmlLink: string | null;
  /** The round this event is linked to, if any. */
  interviewId: string | null;
  /** LIKELY_INTERVIEW when the title/description mentions one of your companies or interview words. */
  kind: 'LIKELY_INTERVIEW' | 'OTHER';
  suggestion: { companyId: string; reason: string } | null;
}

/**
 * Events in [from, to) from the connected calendar, plus sync of linked rounds: a moved event moves its round, a
 * cancelled one marks it CANCELLED_IN_GOOGLE. Cancelled events are left out of the list.
 */
export async function eventsBetween(userId: string, from: string, to: string): Promise<CalendarEventView[]> {
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw httpError(400, 'from and to must be dates');
  const events = await withCalendar(userId, (t, calendarId) => listEvents(t, calendarId, new Date(from).toISOString(), new Date(to).toISOString()));

  const [linked, companies] = await Promise.all([
    prisma.interview.findMany({
      where: { userId, googleEventId: { in: events.map((e) => e.id) } },
      select: { id: true, googleEventId: true, startAt: true, durationMin: true, calendarState: true },
    }),
    prisma.company.findMany({ where: { userId }, select: { id: true, name: true } }),
  ]);
  const byEvent = new Map(linked.map((i) => [i.googleEventId, i]));

  // Follow changes made in Google.
  for (const e of events) {
    const round = byEvent.get(e.id);
    if (!round) continue;
    if (e.status === 'cancelled') {
      if (round.calendarState !== 'CANCELLED_IN_GOOGLE') {
        await prisma.interview.update({ where: { id: round.id }, data: { calendarState: 'CANCELLED_IN_GOOGLE' } });
      }
      continue;
    }
    const times = eventTimes(e);
    if (!times) continue;
    const durationMin = Math.max(5, Math.min(600, Math.round((times.end.getTime() - times.start.getTime()) / 60_000)));
    if (round.startAt.getTime() !== times.start.getTime() || round.durationMin !== durationMin || round.calendarState !== 'LINKED') {
      await prisma.interview.update({ where: { id: round.id }, data: { startAt: times.start, durationMin, calendarState: 'LINKED' } });
    }
  }
  await prisma.calendarConnection.updateMany({ where: { userId }, data: { lastSyncedAt: new Date(), lastError: null } });

  const names = companies.filter((c) => c.name.trim().length >= 3).map((c) => ({ ...c, lower: c.name.trim().toLowerCase() }));
  return events
    .filter((e) => e.status !== 'cancelled')
    .flatMap((e): CalendarEventView[] => {
      const times = eventTimes(e);
      if (!times) return [];
      const text = `${e.summary ?? ''} ${e.description ?? ''}`.toLowerCase();
      const company = names.find((c) => text.includes(c.lower));
      const likely = company || INTERVIEW_WORDS.test(text);
      return [
        {
          id: e.id,
          title: e.summary || '(No title)',
          start: times.start.toISOString(),
          end: times.end.toISOString(),
          allDay: times.allDay,
          link: meetingLink(e),
          location: e.location ?? '',
          attendees: otherAttendees(e),
          htmlLink: e.htmlLink ?? null,
          interviewId: byEvent.get(e.id)?.id ?? null,
          kind: likely ? 'LIKELY_INTERVIEW' : 'OTHER',
          suggestion: company ? { companyId: company.id, reason: `Mentions ${company.name}` } : null,
        },
      ];
    });
}

/** Turn a Google Calendar event into a round on a company card (linked, so it follows the event). */
export async function importEvent(userId: string, { eventId, companyId }: { eventId: string; companyId: string }) {
  const company = await prisma.company.findFirst({ where: { id: companyId, userId }, select: { id: true } });
  if (!company) throw httpError(404, 'Company not found');
  if (await prisma.interview.findFirst({ where: { userId, googleEventId: eventId }, select: { id: true } })) {
    throw httpError(409, 'That event is already a round on one of your cards.');
  }
  const { event, calendarId } = await withCalendar(userId, async (t, cid) => ({ event: await getEvent(t, cid, eventId), calendarId: cid }));
  if (!event || event.status === 'cancelled') throw httpError(404, 'That event no longer exists in Google Calendar.');
  const times = eventTimes(event);
  if (!times) throw httpError(400, 'That event has no start time.');

  return prisma.interview.create({
    data: {
      userId,
      companyId,
      startAt: times.start,
      durationMin: times.allDay === 'ALL_DAY' ? 60 : Math.max(5, Math.min(600, Math.round((times.end.getTime() - times.start.getTime()) / 60_000))),
      round: (event.summary || 'Interview').slice(0, 200),
      interviewers: otherAttendees(event).join(', ').slice(0, 500),
      link: meetingLink(event).slice(0, 1000),
      notes: (event.description ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+\n/g, '\n').trim().slice(0, 4000),
      googleEventId: event.id,
      googleCalendarId: calendarId,
      calendarState: 'LINKED',
    },
    select: { id: true },
  });
}

// ---------- push (only Cointerview's own events) ----------

async function eventBody(userId: string, interviewId: string): Promise<Partial<GoogleEvent>> {
  const i = await prisma.interview.findFirstOrThrow({
    where: { id: interviewId, userId },
    include: { company: { select: { name: true, job: true } } },
  });
  const role = (i.company.job as { title?: string } | null)?.title;
  const end = new Date(i.startAt.getTime() + i.durationMin * 60_000);
  return {
    summary: `${i.company.name} · ${i.round || 'Interview'}`,
    description: [role && `Role: ${role}`, i.interviewers && `With: ${i.interviewers}`, i.link && `Join: ${i.link}`, i.notes, 'Added by Cointerview']
      .filter(Boolean)
      .join('\n\n'),
    location: i.link || undefined,
    start: { dateTime: i.startAt.toISOString() },
    end: { dateTime: end.toISOString() },
    extendedProperties: { private: { [OWNER_KEY]: i.id } },
  };
}

/** Add a round to Google Calendar as a new event Cointerview owns, and link them. */
export async function addToCalendar(userId: string, interviewId: string): Promise<void> {
  const body = await eventBody(userId, interviewId);
  const { event, calendarId } = await withCalendar(userId, async (t, cid) => ({ event: await insertEvent(t, cid, body), calendarId: cid }));
  if (!event) throw httpError(502, "Google Calendar didn't create the event.");
  await prisma.interview.updateMany({
    where: { id: interviewId, userId },
    data: { googleEventId: event.id, googleCalendarId: calendarId, calendarState: 'LINKED' },
  });
}

/** After a round changes in Cointerview: update its event, if Cointerview created it. Imported events aren't touched. */
export async function pushUpdate(userId: string, interviewId: string): Promise<void> {
  const i = await prisma.interview.findFirst({ where: { id: interviewId, userId }, select: { googleEventId: true, googleCalendarId: true, calendarState: true } });
  if (!i?.googleEventId || i.calendarState !== 'LINKED') return;
  await withCalendar(userId, async (t, cid) => {
    const calendarId = i.googleCalendarId ?? cid;
    const current = await getEvent(t, calendarId, i.googleEventId!);
    if (current?.extendedProperties?.private?.[OWNER_KEY] !== interviewId) return; // not ours
    await patchEvent(t, calendarId, i.googleEventId!, await eventBody(userId, interviewId));
  });
}

/** Before a round is deleted in Cointerview: delete its event, if Cointerview created it. */
export async function pushDelete(userId: string, interviewId: string): Promise<void> {
  const i = await prisma.interview.findFirst({ where: { id: interviewId, userId }, select: { googleEventId: true, googleCalendarId: true } });
  if (!i?.googleEventId) return;
  await withCalendar(userId, async (t, cid) => {
    const calendarId = i.googleCalendarId ?? cid;
    const current = await getEvent(t, calendarId, i.googleEventId!);
    if (current?.extendedProperties?.private?.[OWNER_KEY] === interviewId) await deleteEvent(t, calendarId, i.googleEventId!);
  });
}
