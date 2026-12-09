// "What to highlight" for one job: match your resume, stories and project briefs against what the job
// description asks for and what the company values (looked up with Claude's web search tool).

import { createHash } from 'node:crypto';
import { callClaudeWithTools } from './claude.js';
import { documentsText } from './documents-text.js';
import type { CompanyView, HighlightsStatus } from '../types.js';

type HighlightsInput = Pick<CompanyView, 'name' | 'job' | 'notes' | 'documents'>;

/** Fingerprint of everything the highlights are based on, so the UI can say when they're out of date. */
export function highlightsInputHash(company: HighlightsInput, profileText: string): string {
  // The trailing '' was earlier rounds' recordings (removed); kept so existing highlights stay current.
  return createHash('sha1')
    .update(JSON.stringify([profileText, company.name, company.job?.title, company.job?.description, company.notes, documentsText(company), '']))
    .digest('hex')
    .slice(0, 16);
}

export function highlightsStatus(
  company: HighlightsInput & Pick<CompanyView, 'highlights'>,
  profileText: string,
): HighlightsStatus {
  if (!company.highlights) return 'NOT_WRITTEN';
  return company.highlights.inputHash === highlightsInputHash(company, profileText) ? 'CURRENT' : 'OUT_OF_DATE';
}

export async function writeHighlights(company: HighlightsInput, profileText: string): Promise<string> {
  if (!profileText) {
    throw Object.assign(new Error('Your profile is empty. Add your resume or answer a few questions in your profile first.'), { statusCode: 400 });
  }
  const job = company.job;
  const jobBlock = job
    ? `Role: ${job.title}${job.location ? ` (${job.location})` : ''}\n${job.url ? `Posting: ${job.url}\n` : ''}\nJob description:\n${(job.description || '(none)').slice(0, 20_000)}`
    : '(No job selected yet. Work from the company alone.)';

  const text = await callClaudeWithTools({
    maxTokens: 6000,
    tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 3 }],
    system: `You are an interview coach. Your job: tell the candidate which things about themselves to highlight in their interviews for one specific role, so they lead with what this job and this company care about most.

First, work out what matters to the hiring side. If the company sent prep documents, treat them as the most direct evidence: they often name the interview format, the competencies or values being assessed, and questions to prepare for.
- From the job description: the 4–6 requirements and responsibilities that matter most (not every bullet).
- From the company: its mission, values and culture. Use web search (the company's own careers, values or about pages are best) to find what the company says it values. Keep searching brief.

Then match the candidate's evidence (resume, stories in their own words, project briefs) to those needs.

Write in markdown, in this structure:
## What they're looking for
3–6 bullets mixing the job's top needs and the company's values. Mark company values with the source's name, e.g. "(from Acme's values page)".
## Highlight these
5–8 bullets, most important first. Each one: **a short bold headline** — which need or value it answers — the specific evidence (name the project, story or role, with numbers if the candidate gave them) — and one sentence they could actually say, in first person.
## Weave in the company's values
2–3 bullets on how to show their values through the candidate's own experience.
## Their prep questions
Only if the company's documents list questions or topics to prepare for: each one, followed by the best story or project to answer it with and a one-line opener. Leave this section out if there are none.
## Gaps to prepare for
1–3 requirements where the evidence is thin, each with an honest way to address it.

Rules: use only evidence from the candidate's material; never invent experience, numbers, employers or skills. If a requirement has no matching evidence, list it under gaps rather than stretching. Keep it under 700 words and easy to skim right before an interview.`,
    messages: [
      {
        role: 'user',
        content: `<company>\n${company.name}\n</company>\n\n<job>\n${jobBlock}\n</job>\n\n${company.documents?.length ? `<documents_the_company_sent_me>\n${documentsText(company)}\n</documents_the_company_sent_me>\n\n` : ''}${company.notes ? `<my_notes_on_the_company>\n${company.notes}\n</my_notes_on_the_company>\n\n` : ''}<about_me>\n${profileText}\n</about_me>\n\nWhat should I highlight about myself for this role?`,
      },
    ],
  });
  if (!text.trim()) throw new Error('Claude returned no highlights. Try again.');
  // Web search answers can open with a sentence like "I'll look up…" before the real content.
  const start = text.indexOf('## ');
  return start > 0 ? text.slice(start) : text;
}
