// Finding (or creating) the user behind a Google sign-in.
import { prisma, LOCAL_USER_EMAIL } from '../db.js';
import { roleFor } from './config.js';
import { toAuthUser, type AuthUser } from './sessions.js';

export interface GoogleProfile {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

/**
 * Match by Google account id, then by email. The first time an admin signs in, they take over the local user
 * (and with it everything created before sign-in existed). Everyone else gets a new, empty account.
 */
export async function userForGoogleProfile(p: GoogleProfile): Promise<AuthUser> {
  const email = p.email.toLowerCase();
  const details = { name: p.name ?? null, picture: p.picture ?? null, lastSignInAt: new Date() };

  const existing =
    (await prisma.user.findUnique({ where: { googleSub: p.sub } })) ?? (await prisma.user.findUnique({ where: { email } }));
  if (existing) {
    return toAuthUser(await prisma.user.update({ where: { id: existing.id }, data: { ...details, email, googleSub: p.sub } }));
  }

  if (roleFor(email) === 'ADMIN') {
    const local = await prisma.user.findUnique({ where: { email: LOCAL_USER_EMAIL } });
    if (local) {
      return toAuthUser(await prisma.user.update({ where: { id: local.id }, data: { ...details, email, googleSub: p.sub } }));
    }
  }

  return toAuthUser(await prisma.user.create({ data: { ...details, email, googleSub: p.sub } }));
}
