// The Fastify app: shared rules (JSON-only writes, who the user is, errors), the API routes, and the built UI.
import path from 'node:path';
import { existsSync } from 'node:fs';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import type { AuthUser } from './auth/sessions.js';
import { authRoutes } from './routes/auth.js';
import { calendarRoutes } from './routes/calendar.js';

import { healthRoutes } from './routes/health.js';
import { profileRoutes } from './routes/profile.js';
import { companyRoutes } from './routes/companies.js';
import { interviewRoutes } from './routes/interviews.js';
import { jobRoutes } from './routes/jobs.js';
import { CLIENT_DIST } from './paths.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in user, or null. */
    user: AuthUser | null;
    /** Shortcut for user.id. Every service call is scoped to it. */
    userId: string;
  }
}

/** API paths that work without signing in. */
const PUBLIC_API = /^\/api\/(health|auth\/(me|logout|google(\/callback)?))(\?|$)/;


export interface AppOptions {
  /** The signed-in user for a request (from the session cookie), or the local user when sign-in is off. */
  resolveUser: (req: FastifyRequest) => Promise<AuthUser | null>;
  logLevel?: string;
}

export async function buildApp({ resolveUser, logLevel = 'warn' }: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: logLevel }, bodyLimit: 2_000_000 });

  app.decorateRequest('user', null);
  app.decorateRequest('userId', '');
  await app.register(fastifyCookie);

  // Writes must be JSON. Browsers can't send JSON cross-site without a CORS preflight (which we never approve),
  // so other websites can't drive this server, e.g. to make it read a folder or spend your Claude credits.
  app.addHook('onRequest', async (req, reply) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      return reply.code(415).send({ error: 'Expected a JSON request' });
    }
    if (!req.url.startsWith('/api/')) return;
    req.user = await resolveUser(req);
    req.userId = req.user?.id ?? '';
    if (!req.user && !PUBLIC_API.test(req.url)) return reply.code(401).send({ error: 'Please sign in.' });
  });

  app.setErrorHandler((err: FastifyError & { code?: string }, req, reply) => {
    const status = err.code === 'P2025' ? 404 : err.statusCode ?? 500; // P2025: Prisma "record not found"
    if (status >= 500) req.log.error(err);
    reply.code(status).send({ error: status >= 500 && !err.statusCode ? 'Something went wrong on the server.' : err.message });
  });

  await app.register(
    async (api) => {
      await api.register(healthRoutes);
      await api.register(authRoutes);
      await api.register(profileRoutes);
      await api.register(companyRoutes);
      await api.register(interviewRoutes);
      await api.register(calendarRoutes);
      await api.register(jobRoutes);
    },
    { prefix: '/api' },
  );

  // The built UI (npm run build). In development, Vite serves it on :5173 and proxies /api here.
  const hasClient = existsSync(path.join(CLIENT_DIST, 'index.html'));
  if (hasClient) await app.register(fastifyStatic, { root: CLIENT_DIST, wildcard: false });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
    if (req.method === 'GET' && hasClient) return reply.sendFile('index.html'); // single-page app routes
    return reply
      .code(404)
      .type('text/plain')
      .send('Not found. In development, open the Vite dev server (http://localhost:5173). For production, run `npm run build` first.');
  });

  return app;
}
