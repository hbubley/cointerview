// Google Calendar: connect (a separate consent, asked only when the user turns it on), status, events, import.
import type { FastifyInstance, FastifyReply } from 'fastify';
import oauth2 from '@fastify/oauth2';
import { auth, secureCookies } from '../auth/config.js';
import { CALENDAR_SCOPE } from '../lib/google-calendar.js';
import { calendarAvailable, calendarStatus, disconnect, eventsBetween, importEvent, saveConnection } from '../services/calendar.js';
import { httpError } from '../types.js';

declare module 'fastify' {
  interface FastifyInstance {
    googleCalendarOAuth2: oauth2.OAuth2Namespace;
  }
}

/** Why connecting didn't complete; shown on the Calendar view. */
export type CalendarConnectError = 'SCOPE_NOT_GRANTED' | 'NO_REFRESH_TOKEN' | 'FAILED';

const GOOGLE = {
  authorizeHost: 'https://accounts.google.com',
  authorizePath: '/o/oauth2/v2/auth',
  tokenHost: 'https://www.googleapis.com',
  tokenPath: '/oauth2/v4/token',
};

export async function calendarRoutes(app: FastifyInstance) {
  app.get('/calendar/status', async (req) => calendarStatus(req.userId));

  app.post('/calendar/disconnect', async (req) => {
    await disconnect(req.userId);
    return calendarStatus(req.userId);
  });

  // Events in a date range (the month on screen), with linked rounds kept in sync.
  app.get<{ Querystring: { from?: string; to?: string } }>('/calendar/events', async (req) => {
    if (!req.query.from || !req.query.to) throw httpError(400, 'from and to are required');
    return { events: await eventsBetween(req.userId, req.query.from, req.query.to) };
  });

  // Make an event a round on a company card.
  app.post<{ Body: { eventId?: string; companyId?: string } }>('/calendar/import', async (req, reply) => {
    const { eventId, companyId } = req.body;
    if (!eventId || !companyId) throw httpError(400, 'eventId and companyId are required');
    reply.code(201);
    return importEvent(req.userId, { eventId, companyId });
  });

  if (!calendarAvailable()) return;

  // GET /api/calendar/connect → Google consent for calendar access (offline, so we get a refresh token).
  await app.register(oauth2, {
    name: 'googleCalendarOAuth2',
    scope: ['openid', 'email', CALENDAR_SCOPE],
    credentials: { client: { id: auth.clientId, secret: auth.clientSecret }, auth: GOOGLE },
    startRedirectPath: '/calendar/connect',
    callbackUri: `${auth.publicUrl}/api/calendar/callback`,
    callbackUriParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
    pkce: 'S256',
    redirectStateCookieName: 'oauth2-calendar-state',
    verifierCookieName: 'oauth2-calendar-verifier',
    cookie: { secure: secureCookies, sameSite: 'lax', path: '/' },
  });

  const backToCalendar = (reply: FastifyReply, error?: CalendarConnectError) =>
    reply.redirect(`${auth.appUrl}/?view=calendar${error ? `&calendar_error=${error}` : '&calendar=CONNECTED'}`);

  app.get('/calendar/callback', async (req, reply) => {
    try {
      const { token } = await app.googleCalendarOAuth2.getAccessTokenFromAuthorizationCodeFlow(req, reply);
      const granted = String((token as { scope?: string }).scope ?? '').split(' ');
      // Google lets people untick the calendar box on the consent screen.
      if (!granted.includes(CALENDAR_SCOPE)) return backToCalendar(reply, 'SCOPE_NOT_GRANTED');
      if (!token.refresh_token) return backToCalendar(reply, 'NO_REFRESH_TOKEN');
      const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` } });
      const info = (await res.json().catch(() => ({}))) as { email?: string };
      await saveConnection(req.userId, { googleEmail: info.email ?? req.user?.email ?? '', refreshToken: token.refresh_token, scope: granted.join(' ') });
      return backToCalendar(reply);
    } catch (err) {
      req.log.warn({ err }, 'Google Calendar connect failed');
      return backToCalendar(reply, 'FAILED');
    }
  });
}
