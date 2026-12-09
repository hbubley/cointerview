// Google sign-in (OAuth 2.0 authorization code flow with PKCE), who-am-I, and sign-out.
import type { FastifyInstance, FastifyReply } from 'fastify';
import oauth2 from '@fastify/oauth2';
import { auth, isInvited, secureCookies, SESSION_COOKIE } from '../auth/config.js';
import { createSession, deleteSession } from '../auth/sessions.js';
import { userForGoogleProfile } from '../auth/users.js';

declare module 'fastify' {
  interface FastifyInstance {
    googleOAuth2: oauth2.OAuth2Namespace;
  }
}

/** Google's OAuth endpoints (the plugin's own GOOGLE_CONFIGURATION, which its type definitions don't expose). */
const GOOGLE = {
  authorizeHost: 'https://accounts.google.com',
  authorizePath: '/o/oauth2/v2/auth',
  tokenHost: 'https://www.googleapis.com',
  tokenPath: '/oauth2/v4/token',
};

/** Why sign-in didn't complete; shown on the sign-in screen. */
export type SignInError = 'NOT_INVITED' | 'UNVERIFIED_EMAIL' | 'FAILED';

interface GoogleUserInfo {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export async function authRoutes(app: FastifyInstance) {
  app.get('/auth/me', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'Not signed in', mode: auth.mode });
    return { user: req.user, mode: auth.mode };
  });

  app.post('/auth/logout', async (req, reply) => {
    await deleteSession(req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  if (auth.mode !== 'GOOGLE') return;

  // GET /api/auth/google redirects to Google; Google sends the browser back to the callback below.
  // Basic scopes only (no Google review needed). Calendar access will be asked for separately, when turned on.
  await app.register(oauth2, {
    name: 'googleOAuth2',
    scope: ['openid', 'email', 'profile'],
    credentials: { client: { id: auth.clientId, secret: auth.clientSecret }, auth: GOOGLE },
    startRedirectPath: '/auth/google',
    callbackUri: `${auth.publicUrl}/api/auth/google/callback`,
    pkce: 'S256',
    cookie: { secure: secureCookies, sameSite: 'lax', path: '/' },
  });

  const backToApp = (reply: FastifyReply, error?: SignInError) =>
    reply.redirect(error ? `${auth.appUrl}/?signin_error=${error}` : `${auth.appUrl}/`);

  app.get('/auth/google/callback', async (req, reply) => {
    let profile: GoogleUserInfo;
    try {
      const { token } = await app.googleOAuth2.getAccessTokenFromAuthorizationCodeFlow(req, reply);
      const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
      if (!res.ok) throw new Error(`Google userinfo returned ${res.status}`);
      profile = (await res.json()) as GoogleUserInfo;
    } catch (err) {
      req.log.warn({ err }, 'Google sign-in failed');
      return backToApp(reply, 'FAILED');
    }

    if (!profile.email || profile.email_verified !== true) return backToApp(reply, 'UNVERIFIED_EMAIL');
    if (!isInvited(profile.email)) {
      req.log.warn(`Sign-in refused (not invited): ${profile.email}`);
      return backToApp(reply, 'NOT_INVITED');
    }

    const user = await userForGoogleProfile({ sub: profile.sub, email: profile.email, name: profile.name, picture: profile.picture });
    const { token, expiresAt } = await createSession(user.id, req.headers['user-agent']);
    reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, secure: secureCookies, sameSite: 'lax', path: '/', expires: expiresAt });
    return backToApp(reply);
  });
}
