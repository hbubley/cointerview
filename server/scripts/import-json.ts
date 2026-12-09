// One-time import of the old JSON files (data/db.json, data/profile.json) into Postgres.
//   npm run db:import                 → imports into the local user
//   npm run db:import -- you@gmail.com → imports into that user (after Google sign-in exists)
// Safe to re-run: rows keep their original ids and existing ones are skipped. The JSON files aren't changed.
import '../src/env.js';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { prisma, ensureLocalUser } from '../src/db.js';
import { ROOT } from '../src/paths.js';
import type { PipelineStage, RepoStatus } from '../src/generated/prisma/enums.js';

const DATA = path.resolve(ROOT, process.env.DATA_DIR || 'data');

const STAGE_BY_LABEL: Record<string, PipelineStage> = {
  Applied: 'APPLIED',
  'Recruiter screen': 'RECRUITER_SCREEN',
  'Hiring manager': 'HIRING_MANAGER',
  Technical: 'TECHNICAL',
  Onsite: 'ONSITE',
  Offer: 'OFFER',
  Closed: 'CLOSED',
};

// Old, untyped JSON.
const read = (file: string): any => (existsSync(path.join(DATA, file)) ? JSON.parse(readFileSync(path.join(DATA, file), 'utf8')) : null);
const date = (s: unknown) => (typeof s === 'string' && !Number.isNaN(Date.parse(s)) ? new Date(s) : undefined);

const email = process.argv[2];
const userId = email ? (await prisma.user.findUniqueOrThrow({ where: { email } })).id : await ensureLocalUser();
const counts: Record<string, number> = { companies: 0, documents: 0, interviews: 0, stories: 0, repos: 0, resume: 0 };

const db = read('db.json');
// A card with the same name may already exist (e.g. re-created in the app): skip it, and its rounds, so the
// import never makes duplicates.
const skippedCompanies = new Set<string>();
for (const c of db?.companies ?? []) {
  if (await prisma.company.findUnique({ where: { id: c.id } })) continue;
  if (await prisma.company.findFirst({ where: { userId, name: { equals: String(c.name).trim(), mode: 'insensitive' } } })) {
    skippedCompanies.add(c.id);
    continue;
  }
  await prisma.company.create({
    data: {
      id: c.id,
      userId,
      name: c.name,
      stage: STAGE_BY_LABEL[c.stage] ?? 'APPLIED',
      notes: c.notes ?? '',
      job: c.job ?? undefined,
      highlights: c.highlights ?? undefined,
      sortOrder: Number(c.order) || Date.now(),
      createdAt: date(c.createdAt),
      documents: {
        create: (c.documents ?? []).map((d: any) => ({ id: d.id, userId, name: d.name, text: d.text, addedAt: date(d.addedAt) })),
      },
    },
  });
  counts.companies++;
  counts.documents += c.documents?.length ?? 0;
}
for (const i of db?.interviews ?? []) {
  if (await prisma.interview.findUnique({ where: { id: i.id } })) continue;
  if (skippedCompanies.has(i.companyId)) continue; // its card already existed under another id
  if (!(await prisma.company.findUnique({ where: { id: i.companyId } }))) continue; // orphaned
  await prisma.interview.create({
    data: {
      id: i.id,
      userId,
      companyId: i.companyId,
      startAt: new Date(i.start),
      durationMin: Number(i.durationMin) || 45,
      round: i.round ?? '',
      interviewers: i.interviewers ?? '',
      link: i.link ?? '',
      notes: i.notes ?? '',
      createdAt: date(i.createdAt),
    },
  });
  counts.interviews++;
}

const profile = read('profile.json');
if (profile?.resume?.text && !(await prisma.profile.findUnique({ where: { userId } }))?.resumeText) {
  await prisma.profile.upsert({
    where: { userId },
    update: { resumeText: profile.resume.text, resumeFileName: profile.resume.fileName, resumeUpdatedAt: date(profile.resume.updatedAt) },
    create: { userId, resumeText: profile.resume.text, resumeFileName: profile.resume.fileName, resumeUpdatedAt: date(profile.resume.updatedAt) },
  });
  counts.resume = 1;
}
for (const s of profile?.stories ?? []) {
  if (await prisma.story.findUnique({ where: { id: s.id } })) continue;
  await prisma.story.create({
    data: { id: s.id, userId, questionId: s.questionId ?? null, question: s.question ?? '', answer: s.answer, updatedAt: date(s.updatedAt) },
  });
  counts.stories++;
}
for (const r of profile?.repos ?? []) {
  if (await prisma.repo.findUnique({ where: { id: r.id } })) continue;
  const status: RepoStatus = r.status === 'ready' ? 'READY' : 'FAILED';
  await prisma.repo.create({
    data: {
      id: r.id,
      userId,
      input: r.input,
      name: r.name ?? r.input,
      source: r.cloned ? 'GIT_URL' : 'LOCAL_FOLDER',
      status,
      error: status === 'FAILED' ? r.error || 'Imported before the scan finished. Rescan it.' : null,
      dir: r.dir ?? null,
      stats: r.stats ?? undefined,
      brief: r.brief ?? null,
      addedAt: date(r.addedAt),
      scannedAt: date(r.scannedAt),
    },
  });
  counts.repos++;
}

console.log(`Imported into ${email ?? 'the local user'}:`, counts, skippedCompanies.size ? `(skipped ${skippedCompanies.size} card(s) that already exist by name)` : '');
await prisma.$disconnect();
