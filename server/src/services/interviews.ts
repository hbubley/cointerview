// Scheduled interviews (the Calendar).
import { prisma } from '../db.js';
import type { Interview } from '../generated/prisma/client.js';
import { httpError, type InterviewView } from '../types.js';
import { getCompany } from './companies.js';


const toView = (i: Interview): InterviewView => ({
  id: i.id,
  companyId: i.companyId,
  start: i.startAt.toISOString(),
  durationMin: i.durationMin,
  round: i.round,
  interviewers: i.interviewers,
  link: i.link,
  notes: i.notes,
  calendarState: i.calendarState,
  createdAt: i.createdAt.toISOString(),
  updatedAt: i.updatedAt.toISOString(),
});

export interface InterviewInput {
  companyId?: string;
  start?: string;
  durationMin?: number | string;
  round?: string;
  interviewers?: string;
  link?: string;
  notes?: string;
}

async function clean(userId: string, i: InterviewInput) {
  if (!i.companyId) throw httpError(400, 'companyId is required');
  await getCompany(userId, i.companyId); // must be yours
  if (!i.start || Number.isNaN(Date.parse(i.start))) throw httpError(400, 'A valid start time is required');
  return {
    companyId: i.companyId,
    startAt: new Date(i.start),
    durationMin: Math.max(5, Math.min(600, Number(i.durationMin) || 45)),
    round: String(i.round ?? ''),
    interviewers: String(i.interviewers ?? ''),
    link: String(i.link ?? ''),
    notes: String(i.notes ?? ''),
  };
}

export async function listInterviews(userId: string, { from, to }: { from?: string; to?: string } = {}): Promise<InterviewView[]> {
  const rows = await prisma.interview.findMany({
    where: { userId, startAt: { gte: from ? new Date(from) : undefined, lt: to ? new Date(to) : undefined } },
    orderBy: { startAt: 'asc' },
  });
  return rows.map(toView);
}

export async function getInterview(userId: string, id: string): Promise<InterviewView> {
  const row = await prisma.interview.findFirst({ where: { id, userId } });
  if (!row) throw httpError(404, 'Interview not found');
  return toView(row);
}

export async function createInterview(userId: string, input: InterviewInput): Promise<InterviewView> {
  return toView(await prisma.interview.create({ data: { userId, ...(await clean(userId, input)) } }));
}

export async function updateInterview(userId: string, id: string, patch: InterviewInput): Promise<InterviewView> {
  const current = await getInterview(userId, id);
  const { calendarState: _calendarState, ...rest } = current;
  const merged: InterviewInput = { ...rest };
  for (const k of ['companyId', 'start', 'durationMin', 'round', 'interviewers', 'link', 'notes'] as const) {
    if (patch[k] !== undefined) (merged as Record<string, unknown>)[k] = patch[k];
  }
  await prisma.interview.updateMany({ where: { id, userId }, data: await clean(userId, merged) });
  return getInterview(userId, id);
}

export async function deleteInterview(userId: string, id: string): Promise<void> {
  const { count } = await prisma.interview.deleteMany({ where: { id, userId } });
  if (!count) throw httpError(404, 'Interview not found');
}
