// Company summaries: written once per card by Claude (with a short web search), in the background, and saved.
// Refreshed only when the user asks. Status is an enum on the card: NOT_STARTED → WRITING → READY / FAILED.
import { prisma } from '../db.js';
import { callClaudeWithTools, claudeConfigured } from '../lib/claude.js';
import { boardAbout } from '../lib/jobs.js';
import type { Job } from '../types.js';

/** Cards being written right now in this process (so a busy list page doesn't start the same one twice). */
const running = new Set<string>();

/** A summary that was being written when the server stopped will never finish. */
export async function markInterruptedBriefs(): Promise<void> {
  await prisma.company.updateMany({ where: { briefStatus: 'WRITING' }, data: { briefStatus: 'FAILED', briefError: 'Interrupted. Refresh to try again.' } });
}

/** Start writing a card's summary in the background (no-op without Claude, or if it's already running). */
export function startBrief(userId: string, companyId: string): void {
  if (!claudeConfigured() || running.has(companyId)) return;
  running.add(companyId);
  void writeBrief(userId, companyId).finally(() => running.delete(companyId));
}

/** Cards that never got a summary (e.g. added before this feature): write them now, a few at a time. */
export async function startMissingBriefs(userId: string, max = 3): Promise<void> {
  if (!claudeConfigured()) return;
  const missing = await prisma.company.findMany({
    where: { userId, briefStatus: 'NOT_STARTED' },
    select: { id: true },
    orderBy: { createdAt: 'desc' },
    take: max,
  });
  for (const c of missing) startBrief(userId, c.id);
}

async function writeBrief(userId: string, companyId: string): Promise<void> {
  const { count } = await prisma.company.updateMany({ where: { id: companyId, userId }, data: { briefStatus: 'WRITING', briefError: null } });
  if (!count) return;
  try {
    const c = await prisma.company.findFirstOrThrow({ where: { id: companyId, userId }, select: { name: true, job: true } });
    const job = c.job as Job | null;
    const about = job?.board && job.provider !== 'manual' ? await boardAbout(job.provider, job.board).catch(() => '') : '';
    const text = await callClaudeWithTools({
      maxTokens: 3000,
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 3 }],
      system: `You write short company briefs for a job candidate to skim before interviews. Use web search (the company's own site, recent reputable news, its engineering blog) to check facts. Keep searching brief.

Write in markdown, at most 220 words, in this structure (leave out any section you have no evidence for):
**What they do:** 1–2 sentences: the product and who it's for.
**Business:** customers or market, business model, notable competitors.
**Stage & size:** founded, HQ, headcount, public or private, latest funding (amount, round, date) if known.
**Recent news:** 1–3 dated items from the last 12 months.
**Engineering:** what their engineering team works on or writes about, if you found it.

Rules: only facts you found or that the provided text states; mark estimates as approximate; give dates for anything time-sensitive. No preamble.`,
      messages: [
        {
          role: 'user',
          content: `<company>${c.name}</company>\n${job?.title ? `<role>${job.title}${job.location ? ` (${job.location})` : ''}</role>\n` : ''}${about ? `<about_from_their_job_board>\n${about.slice(0, 4000)}\n</about_from_their_job_board>\n` : ''}${job?.description ? `<job_description_excerpt>\n${job.description.slice(0, 3000)}\n</job_description_excerpt>\n` : ''}\nWrite the brief for ${c.name}.`,
        },
      ],
    });
    const start = text.indexOf('**');
    const brief = { text: (start > 0 ? text.slice(start) : text).trim(), generatedAt: new Date().toISOString() };
    if (!brief.text) throw new Error('Claude returned no summary.');
    await prisma.company.updateMany({ where: { id: companyId, userId }, data: { brief, briefStatus: 'READY', briefError: null } });
  } catch (err) {
    console.error(`[company brief ${companyId}]`, (err as Error).message);
    await prisma.company
      .updateMany({ where: { id: companyId, userId }, data: { briefStatus: 'FAILED', briefError: (err as Error).message.slice(0, 500) } })
      .catch(() => {});
  }
}
