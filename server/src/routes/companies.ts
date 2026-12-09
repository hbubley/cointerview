// Company cards: CRUD, prep documents, and "What to highlight".
import type { FastifyInstance } from 'fastify';
import { documentToText } from '../lib/documents.js';
import { highlightsInputHash, highlightsStatus, writeHighlights } from '../lib/highlights.js';
import { getJobDetail } from '../lib/jobs.js';
import { claudeConfigured } from '../lib/claude.js';
import * as companies from '../services/companies.js';
import { promptText } from '../services/profile.js';
import { startBrief, startMissingBriefs } from '../services/company-brief.js';
import { httpError, type Job } from '../types.js';

/** What the client sends to pick a job: a board posting, or details typed/pasted in. */
type JobChoice =
  | { provider: string; board: string; jobId: string }
  | { manual: { title?: string; url?: string; location?: string; description?: string } }
  | null;

async function resolveJob(choice: JobChoice | undefined): Promise<Job | null | undefined> {
  if (choice === undefined) return undefined;
  if (choice === null) return null;
  if ('manual' in choice) {
    const m = choice.manual;
    return {
      provider: 'manual',
      title: String(m.title ?? '').trim() || 'Untitled role',
      url: m.url ?? '',
      location: m.location ?? '',
      department: '',
      description: String(m.description ?? '').slice(0, 40_000),
    };
  }
  return getJobDetail(choice.provider, choice.board, choice.jobId);
}

type CompanyBody = Omit<companies.CompanyPatch, 'job'> & { job?: JobChoice };

export async function companyRoutes(app: FastifyInstance) {
  app.get('/companies', async (req) => {
    void startMissingBriefs(req.userId).catch(() => {}); // cards that never got a summary
    const [list, profileText] = await Promise.all([companies.listCompanies(req.userId), promptText(req.userId)]);
    const withStatus = list.map((c) => ({ ...c, highlightsStatus: highlightsStatus(c, profileText) }));
    return {
      companies: withStatus,
      stages: companies.STAGES,
      outcomes: companies.OUTCOMES,
      nudgeAfterDays: companies.IDLE_DAYS_BEFORE_NUDGE,
    };
  });

  app.post<{ Body: CompanyBody }>('/companies', async (req, reply) => {
    const job = await resolveJob(req.body.job);
    const created = await companies.createCompany(req.userId, { ...req.body, job: job ?? null });
    startBrief(req.userId, created.id); // written once, in the background
    reply.code(201);
    return { ...created, briefStatus: 'WRITING' };
  });

  app.patch<{ Params: { id: string }; Body: CompanyBody }>('/companies/:id', async (req) => {
    const { job, ...rest } = req.body;
    return companies.updateCompany(req.userId, req.params.id, { ...rest, highlights: undefined, job: await resolveJob(job) });
  });

  // Rewrite the company summary (in the background; poll GET /companies).
  app.post<{ Params: { id: string } }>('/companies/:id/brief', async (req) => {
    if (!claudeConfigured()) throw httpError(400, 'ANTHROPIC_API_KEY is not set on the server');
    await companies.getCompany(req.userId, req.params.id); // must be yours
    startBrief(req.userId, req.params.id);
    return { ok: true };
  });

  // Close an opportunity, or edit a closed one's details. Body: { outcome, reachedStage?, closedAt?, notes? }
  app.post<{ Params: { id: string }; Body: companies.CloseInput }>('/companies/:id/close', async (req) =>
    companies.closeCompany(req.userId, req.params.id, req.body),
  );

  app.post<{ Params: { id: string } }>('/companies/:id/reopen', async (req) =>
    companies.reopenCompany(req.userId, req.params.id),
  );

  // "Keep open": stop suggesting to close this card for a few more days.
  app.post<{ Params: { id: string } }>('/companies/:id/snooze', async (req) =>
    companies.snoozeNudge(req.userId, req.params.id),
  );

  app.delete<{ Params: { id: string } }>('/companies/:id', async (req) => {
    await companies.deleteCompany(req.userId, req.params.id);
    return { ok: true };
  });

  // "What to highlight": Claude (with a short web search for the company's values). Saved on the card.
  app.post<{ Params: { id: string } }>('/companies/:id/highlights', async (req) => {
    if (!claudeConfigured()) throw httpError(400, 'ANTHROPIC_API_KEY is not set on the server');
    const company = await companies.getCompany(req.userId, req.params.id);
    const profileText = await promptText(req.userId);
    const text = await writeHighlights(company, profileText);
    const highlights = { text, generatedAt: new Date().toISOString(), inputHash: highlightsInputHash(company, profileText) };
    const updated = await companies.updateCompany(req.userId, company.id, { highlights });
    return { ...updated, highlightsStatus: 'CURRENT' };
  });

  // Prep documents the company sent. Body: { fileName, dataBase64 } (read on the server, no Claude) or { name, text }.
  app.post<{ Params: { id: string }; Body: { fileName?: string; dataBase64?: string; name?: string; text?: string } }>(
    '/companies/:id/documents',
    { bodyLimit: 12_000_000 },
    async (req, reply) => {
      const { fileName, dataBase64, name, text } = req.body;
      const body = dataBase64 ? await documentToText({ fileName, dataBase64 }) : text;
      reply.code(201);
      return companies.addDocument(req.userId, req.params.id, { name: name || fileName, text: body });
    },
  );

  app.delete<{ Params: { id: string; docId: string } }>('/companies/:id/documents/:docId', async (req) => {
    await companies.deleteDocument(req.userId, req.params.id, req.params.docId);
    return { ok: true };
  });
}
