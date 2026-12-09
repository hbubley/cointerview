// Sign-in settings, from the environment.
//
//   GOOGLE (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET set): Google sign-in, invite-only.
//   LOCAL  (not set): no sign-in, everything belongs to one local user. Only allowed on 127.0.0.1.
import { config } from '../env.js';

export type AuthMode = 'GOOGLE' | 'LOCAL';
/** What a user may do. Admins can use server-wide features (e.g. adding repos by local folder). */
export type Role = 'ADMIN' | 'MEMBER';

const emails = (v: string | undefined) =>
  new Set((v ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
const trimSlash = (u: string) => u.replace(/\/+$/, '');

const clientId = process.env.GOOGLE_CLIENT_ID ?? '';
const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? '';

export const auth = {
  mode: (clientId && clientSecret ? 'GOOGLE' : 'LOCAL') as AuthMode,
  clientId,
  clientSecret,
  /** Where this server is reachable; Google sends people back to `${publicUrl}/api/auth/google/callback`. */
  publicUrl: trimSlash(process.env.PUBLIC_URL || `http://localhost:${config.port}`),
  /** Where the UI is, to return to after signing in (the Vite dev server in development). */
  appUrl: trimSlash(process.env.APP_URL || process.env.PUBLIC_URL || 'http://localhost:5173'),
  /** Invite list. Admins are always invited. */
  allowed: emails(process.env.ALLOWED_EMAILS),
  admins: emails(process.env.ADMIN_EMAILS),
};

export const roleFor = (email: string): Role => (auth.admins.has(email.toLowerCase()) ? 'ADMIN' : 'MEMBER');
export const isInvited = (email: string): boolean => auth.admins.has(email.toLowerCase()) || auth.allowed.has(email.toLowerCase());
/** Cookies must be Secure when the site is served over HTTPS. */
export const secureCookies = auth.publicUrl.startsWith('https://');

export const SESSION_COOKIE = 'cointerview_session';
