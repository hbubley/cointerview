// Sign-in sessions. The browser's cookie holds a random token; the database stores only its SHA-256 hash.
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../db.js';
import { roleFor, type Role } from './config.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  picture: string | null;
  role: Role;
}

const SESSION_DAYS = 30;
/** Extend the session (and write lastSeenAt) at most this often, not on every request. */
const TOUCH_EVERY_MS = 60 * 60 * 1000;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const expiry = () => new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

export const toAuthUser = (u: { id: string; email: string; name: string | null; picture: string | null }): AuthUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  picture: u.picture,
  role: roleFor(u.email),
});

export async function createSession(userId: string, userAgent?: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = expiry();
  await prisma.session.create({ data: { id: hash(token), userId, expiresAt, userAgent: userAgent?.slice(0, 300) } });
  return { token, expiresAt };
}

/** The signed-in user for a session cookie, or null. Slides the 30-day expiry while it's being used. */
export async function userForSession(token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  const id = hash(token);
  const session = await prisma.session.findUnique({ where: { id }, include: { user: true } });
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() <= now) {
    await prisma.session.deleteMany({ where: { id } });
    return null;
  }
  if (now - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await prisma.session.update({ where: { id }, data: { lastSeenAt: new Date(now), expiresAt: expiry() } });
  }
  return toAuthUser(session.user);
}

export async function deleteSession(token: string | undefined): Promise<void> {
  if (token) await prisma.session.deleteMany({ where: { id: hash(token) } });
}

export async function pruneExpiredSessions(): Promise<number> {
  const { count } = await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return count;
}
