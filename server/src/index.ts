import { config } from './env.js'; // first: loads .env before anything reads process.env
import { prisma, ensureLocalUser } from './db.js';
import { buildApp } from './app.js';
import { VERSION } from './paths.js';
import { claudeConfigured } from './lib/claude.js';
import { markInterruptedScans } from './services/profile.js';
import { markInterruptedBriefs } from './services/company-brief.js';
import { auth, SESSION_COOKIE } from './auth/config.js';
import { pruneExpiredSessions, toAuthUser, userForSession, type AuthUser } from './auth/sessions.js';
import type { FastifyRequest } from 'fastify';

// Without sign-in, anyone who can reach the server is "you". Only allow that on this computer.
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
if (auth.mode === 'LOCAL' && !LOOPBACK.includes(config.host)) {
  throw new Error(`Refusing to listen on ${config.host} without sign-in. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see README → Sign-in).`);
}

await markInterruptedScans();
await markInterruptedBriefs();
await pruneExpiredSessions();
setInterval(() => void pruneExpiredSessions().catch(() => {}), 24 * 60 * 60 * 1000).unref();

let resolveUser: (req: FastifyRequest) => Promise<AuthUser | null>;
if (auth.mode === 'GOOGLE') {
  resolveUser = (req) => userForSession(req.cookies[SESSION_COOKIE]);
} else {
  const row = await prisma.user.findUniqueOrThrow({ where: { id: await ensureLocalUser() } });
  const local: AuthUser = { ...toAuthUser(row), name: 'Local user', role: 'ADMIN' }; // you own everything on your own computer
  resolveUser = async () => local;
}

const app = await buildApp({ resolveUser });

await app.listen({ port: config.port, host: config.host });
console.log(`Cointerview v${VERSION} on http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
console.log(`  Claude:  ${claudeConfigured() ? 'configured' : 'MISSING ANTHROPIC_API_KEY'}`);
console.log(
  auth.mode === 'GOOGLE'
    ? `  Sign-in: Google (${auth.admins.size} admin, ${auth.allowed.size} invited)\n` +
        `  Google redirect URIs to register: ${auth.publicUrl}/api/auth/google/callback and ${auth.publicUrl}/api/calendar/callback`
    : '  Sign-in: off (local user only; set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to turn on)',
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
