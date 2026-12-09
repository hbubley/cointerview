// The Prisma client (Postgres through the node-postgres driver adapter, as Prisma 7 requires).
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

if (!process.env.DATABASE_URL) {
  throw new Error(
    'DATABASE_URL is not set. Add your Neon connection string to .env (see README → Database), then run `npm run db:deploy`.',
  );
}

/**
 * Neon's URLs say sslmode=require. node-postgres currently treats that as full certificate verification but will
 * weaken it to libpq's meaning in its next major version, so ask for verify-full explicitly to keep that.
 */
function strictTls(url: string): string {
  const u = new URL(url);
  if (['require', 'prefer', 'verify-ca'].includes(u.searchParams.get('sslmode') ?? '')) u.searchParams.set('sslmode', 'verify-full');
  return u.toString();
}

export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: strictTls(process.env.DATABASE_URL) }) });

/**
 * Until Google sign-in is added, everything belongs to one local user. The sign-in step replaces this with the
 * signed-in user's id; services already take a userId, so nothing else changes.
 */
export const LOCAL_USER_EMAIL = 'local@cointerview.local';

export async function ensureLocalUser(): Promise<string> {
  const user = await prisma.user.upsert({
    where: { email: LOCAL_USER_EMAIL },
    update: {},
    create: { email: LOCAL_USER_EMAIL, name: 'Local user' },
  });
  return user.id;
}
