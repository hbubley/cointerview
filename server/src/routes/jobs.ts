import type { FastifyInstance } from 'fastify';
import { isSource, lookupJobs, SOURCE_LABELS } from '../lib/jobs.js';
import { httpError } from '../types.js';

export async function jobRoutes(app: FastifyInstance) {
  // One job board at a time; pass ?after=<source> to try the next one. No Claude tokens.
  app.get<{ Querystring: { company?: string; after?: string } }>('/jobs/lookup', async (req) => {
    const company = req.query.company?.trim();
    const after = req.query.after || undefined;
    if (!company) throw httpError(400, 'company is required');
    if (after !== undefined && !isSource(after)) throw httpError(400, 'Unknown source');
    return { ...(await lookupJobs(company, after)), labels: SOURCE_LABELS };
  });
}
