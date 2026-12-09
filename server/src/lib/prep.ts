// Profile helpers: the get-to-know-you questions (static, from questions.json) and repo briefs (Claude).

import { readFile } from 'node:fs/promises';
import { QUESTIONS_FILE } from '../paths.js';
import { callClaude } from './claude.js';


/** Read on every call so edits to questions.json show up without a restart. */
export interface BankQuestion {
  id: string;
  category: string;
  question: string;
}

async function loadQuestions(): Promise<BankQuestion[]> {
  const { questions = [] } = JSON.parse(await readFile(QUESTIONS_FILE, 'utf8')) as { questions?: BankQuestion[] };
  return questions.filter((q) => q?.id && q?.question);
}

/**
 * Next get-to-know-you question: the first one in questions.json you haven't answered or skipped.
 * No Claude call. `skip` holds ids of questions passed on this session.
 */
export async function nextQuestion(stories: { questionId: string | null; question: string }[], skip: string[] = []) {
  const questions = await loadQuestions();
  const answered = new Set(stories.map((s) => s.questionId).filter(Boolean));
  const answeredText = new Set(stories.map((s) => s.question)); // stories saved before ids existed
  const done = (q: BankQuestion) => answered.has(q.id) || answeredText.has(q.question);
  const next = questions.find((q) => !done(q) && !skip.includes(q.id));
  return {
    ...(next ?? { id: null, category: null, question: null }),
    answered: questions.filter(done).length,
    total: questions.length,
  };
}

/** Turn a repository digest into an interview brief, written in markdown. */
export function writeRepoBrief(digest: string): Promise<string> {
  return callClaude({
    maxTokens: 2_500,
    system: `You write interview-prep briefs about a candidate's software projects, working from a digest of the repository: file tree, READMEs, dependency manifests, commit messages and key source files. The candidate will use this brief to prepare for interviews, so it must be accurate and easy to skim.

Write in markdown, in this structure:
**What it is:** 2–3 sentences: what the project does and who it's for.
**Stack:** languages, frameworks, key libraries and infrastructure, on one line.
**What I built:** bullets on the candidate's own contributions, in first person ("I built…"), based on their commit messages and the files they changed most. If the digest says their commits couldn't be identified, say authorship is unknown, describe the project's main parts instead, and don't claim them.
**Interesting decisions and challenges:** 3–5 bullets about real design choices, trade-offs or hard problems visible in the code or history, naming the modules or files involved.
**Scale and impact clues:** only what the evidence shows, such as size, commit counts, timespan, users or performance work. Leave this out if there's nothing.
**Likely interview questions:** 4–6 questions an interviewer might ask about this project, each followed by a one-line talking point.

Rules: never invent metrics, users, employers or outcomes that aren't in the digest. If something is a reasonable inference rather than a stated fact, say "likely". Keep the brief under 600 words.`,
    messages: [{ role: 'user', content: digest }],
  });
}
