// Copy one user's data from another database (e.g. a Neon dev branch) into the one in .env (e.g. production).
//
//   SOURCE_DATABASE_URL="$(neon connection-string dev)" npm run db:copy-user -- you@gmail.com
//
// Rows keep their ids and are copied in foreign-key order: user, profile, stories, repos, companies, prep
// documents, rounds, Google Calendar connection. Rows that already exist in the target are skipped, so
// it's safe to re-run. Sign-in sessions aren't copied (sign in again). Everything is written in one transaction.
// Both databases must be on the same migrations (run `npm run db:deploy` on the target first).
// The Google Calendar token stays encrypted; the target app needs the same TOKEN_ENCRYPTION_KEY to use it.
import '../src/env.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.js';
import { prisma as target } from '../src/db.js';

const email = process.argv[2]?.toLowerCase();
const sourceUrl = process.env.SOURCE_DATABASE_URL;
if (!email || !sourceUrl) {
  console.error('Usage: SOURCE_DATABASE_URL="$(neon connection-string dev)" npm run db:copy-user -- you@gmail.com');
  process.exit(1);
}
const targetUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '';
const host = (u: string) => new URL(u).hostname.replace('-pooler', '');
if (host(sourceUrl) === host(targetUrl)) {
  console.error('The source and target are the same database. Point .env at the target (e.g. `neon checkout production`).');
  process.exit(1);
}

const strictTls = (url: string) => url.replace(/sslmode=(require|prefer|verify-ca)/, 'sslmode=verify-full');
const source = new PrismaClient({ adapter: new PrismaPg({ connectionString: strictTls(sourceUrl) }) });

try {
  const user = await source.user.findUnique({ where: { email } });
  if (!user) throw new Error(`No user ${email} in the source database.`);
  const where = { userId: user.id };

  const [profile, stories, repos, companies, documents, interviews, calendar] = await Promise.all([
    source.profile.findMany({ where }),
    source.story.findMany({ where }),
    source.repo.findMany({ where }),
    source.company.findMany({ where }),
    source.companyDocument.findMany({ where }),
    source.interview.findMany({ where }),
    source.calendarConnection.findMany({ where }),
  ]);

  // JSON columns come back as plain values; a database NULL must be written as Prisma.DbNull.
  const jv = (v: Prisma.JsonValue) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

  /** Create the profile, or fill in the resume if the target's profile has none. */
  async function copyProfile(tx: Prisma.TransactionClient): Promise<string> {
    const p = profile[0];
    if (!p) return 'none in source';
    const current = await tx.profile.findUnique({ where: { userId: p.userId } });
    if (!current) return (await tx.profile.create({ data: p }), 'created');
    if (!current.resumeText && p.resumeText) {
      await tx.profile.update({ where: { userId: p.userId }, data: { resumeText: p.resumeText, resumeFileName: p.resumeFileName, resumeUpdatedAt: p.resumeUpdatedAt } });
      return 'resume filled in';
    }
    return 'kept target';
  }

  const existing = await target.user.findUnique({ where: { email } });
  if (existing && existing.id !== user.id) {
    throw new Error(`${email} already exists in the target with a different id. Nothing was copied.`);
  }

  const counts = await target.$transaction(
    async (tx) => ({
      // A Neon branch starts as a copy of its parent, so the target can already have this user's row under its
      // old identity (e.g. the local user, before Google sign-in took it over). Bring that row up to date.
      user: (await tx.user.findUnique({ where: { id: user.id } }))
        ? (await tx.user.update({
            where: { id: user.id },
            data: { email: user.email, googleSub: user.googleSub, name: user.name, picture: user.picture, lastSignInAt: user.lastSignInAt },
          }), 'updated')
        : (await tx.user.create({ data: user }), 'created'),
      profile: await copyProfile(tx),
      stories: (await tx.story.createMany({ data: stories, skipDuplicates: true })).count,
      repos: (await tx.repo.createMany({ data: repos.map((r) => ({ ...r, stats: jv(r.stats) })), skipDuplicates: true })).count,
      companies: (await tx.company.createMany({ data: companies.map((c) => ({ ...c, job: jv(c.job), highlights: jv(c.highlights), brief: jv(c.brief) })), skipDuplicates: true })).count,
      documents: (await tx.companyDocument.createMany({ data: documents, skipDuplicates: true })).count,
      rounds: (await tx.interview.createMany({ data: interviews, skipDuplicates: true })).count,
      calendar: (await tx.calendarConnection.createMany({ data: calendar, skipDuplicates: true })).count,
    }),
    { timeout: 60_000 },
  );

  console.log(`Copied ${email} (new rows; existing ones were skipped):`, counts);
  console.log('In the source:', {
    profile: profile.length, stories: stories.length, repos: repos.length, companies: companies.length,
    documents: documents.length, rounds: interviews.length, calendar: calendar.length,
  });
} finally {
  await source.$disconnect();
  await target.$disconnect();
}
