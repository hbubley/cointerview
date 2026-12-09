// Your profile: resume text, answers to the get-to-know-you questions, and repos with their briefs.
import { prisma } from '../db.js';
import { Prisma, type Repo, type Story } from '../generated/prisma/client.js';
import type { RepoSource, RepoStatus } from '../generated/prisma/enums.js';
import { httpError, type RepoView, type ResumeView, type StoryView } from '../types.js';

const clean = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

const toStory = (s: Story): StoryView => ({
  id: s.id,
  questionId: s.questionId,
  question: s.question,
  answer: s.answer,
  updatedAt: s.updatedAt.toISOString(),
});

const toRepo = (r: Repo): RepoView => ({
  id: r.id,
  input: r.input,
  name: r.name,
  source: r.source,
  status: r.status,
  error: r.error,
  dir: r.dir,
  stats: r.stats,
  brief: r.brief,
  addedAt: r.addedAt.toISOString(),
  scannedAt: r.scannedAt?.toISOString() ?? null,
});

export const SCAN_IN_PROGRESS: RepoStatus[] = ['QUEUED', 'CLONING', 'READING_FILES', 'WRITING_BRIEF'];

/** A scan that was running when the server stopped will never finish. */
export async function markInterruptedScans(): Promise<void> {
  await prisma.repo.updateMany({
    where: { status: { in: SCAN_IN_PROGRESS } },
    data: { status: 'FAILED', error: 'Scan was interrupted. Rescan it.' },
  });
}

/** Everything the Profile screen shows. */
export async function getProfile(userId: string): Promise<{ resume: ResumeView | null; stories: StoryView[]; repos: RepoView[] }> {
  const [p, stories, repos] = await Promise.all([
    prisma.profile.findUnique({ where: { userId } }),
    prisma.story.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    prisma.repo.findMany({ where: { userId }, orderBy: { addedAt: 'asc' } }),
  ]);
  return {
    resume: p?.resumeText ? { text: p.resumeText, fileName: p.resumeFileName, updatedAt: p.resumeUpdatedAt?.toISOString() ?? null } : null,
    stories: stories.map(toStory),
    repos: repos.map(toRepo),
  };
}

// ----- resume -----

export async function setResume(userId: string, { text, fileName = null }: { text: unknown; fileName?: string | null }): Promise<ResumeView | null> {
  const body = clean(text, 60_000);
  const data = { resumeText: body || null, resumeFileName: body ? fileName : null, resumeUpdatedAt: new Date() };
  await prisma.profile.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  return (await getProfile(userId)).resume;
}

// ----- stories -----

export async function addStory(userId: string, { question, answer, questionId }: { question?: string; answer?: string; questionId?: string | null }): Promise<StoryView> {
  const a = clean(answer, 20_000);
  if (!a) throw httpError(400, 'answer is required');
  const s = await prisma.story.create({
    data: { userId, questionId: questionId ? clean(questionId, 100) : null, question: clean(question, 1_000), answer: a },
  });
  return toStory(s);
}

export async function updateStory(userId: string, id: string, { question, answer }: { question?: string; answer?: string }): Promise<StoryView> {
  const { count } = await prisma.story.updateMany({
    where: { id, userId },
    data: { question: question == null ? undefined : clean(question, 1_000), answer: answer == null ? undefined : clean(answer, 20_000) },
  });
  if (!count) throw httpError(404, 'Story not found');
  return toStory(await prisma.story.findUniqueOrThrow({ where: { id } }));
}

export async function deleteStory(userId: string, id: string): Promise<void> {
  await prisma.story.deleteMany({ where: { id, userId } });
}

// ----- repos -----

export async function getRepo(userId: string, id: string): Promise<RepoView | null> {
  const r = await prisma.repo.findFirst({ where: { id, userId } });
  return r ? toRepo(r) : null;
}

export async function findRepoByInput(userId: string, input: string): Promise<RepoView | null> {
  const r = await prisma.repo.findFirst({ where: { userId, input } });
  return r ? toRepo(r) : null;
}

export async function addRepo(userId: string, input: string, source: RepoSource): Promise<RepoView> {
  return toRepo(await prisma.repo.create({ data: { userId, input, name: input, source, status: 'QUEUED' } }));
}

export interface RepoPatch {
  name?: string;
  status?: RepoStatus;
  error?: string | null;
  dir?: string | null;
  stats?: unknown;
  brief?: string | null;
  scannedAt?: Date | null;
}

/** Returns the updated repo, or null if it was removed (e.g. deleted while a scan was running). */
export async function updateRepo(userId: string, id: string, patch: RepoPatch): Promise<RepoView | null> {
  const { stats, ...rest } = patch;
  const { count } = await prisma.repo.updateMany({
    where: { id, userId },
    data: { ...rest, stats: stats === undefined ? undefined : stats === null ? Prisma.DbNull : (stats as Prisma.InputJsonValue) },
  });
  return count ? getRepo(userId, id) : null;
}

export async function deleteRepo(userId: string, id: string): Promise<void> {
  await prisma.repo.deleteMany({ where: { id, userId } });
}

// ----- prompt -----

/** Everything Claude should know about you, as plain text. Empty string if there's nothing yet. */
export async function promptText(userId: string, maxChars = 80_000): Promise<string> {
  const { resume, stories, repos } = await getProfile(userId);
  const parts: string[] = [];
  if (resume?.text) parts.push(`## My resume\n${resume.text}`);
  const answered = stories.filter((s) => s.answer);
  if (answered.length) {
    parts.push('## My stories, in my own words');
    for (const s of answered) parts.push(`### ${s.question || 'Story'}\n${s.answer}`);
  }
  const briefed = repos.filter((r) => r.brief);
  if (briefed.length) {
    parts.push('## Projects I worked on (briefs written from their repositories)');
    for (const r of briefed) parts.push(`### ${r.name}\n${r.brief}`);
  }
  const text = parts.join('\n\n');
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n[…background truncated…]` : text;
}
