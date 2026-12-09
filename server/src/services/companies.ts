// Company cards (company + role), their prep documents, and the shape the API returns.
import { prisma } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';
import { CloseOutcome, OpportunityStatus, PipelineStage } from '../generated/prisma/enums.js';
import { httpError, type ActivityView, type CompanyView, type Highlights, type Job } from '../types.js';
import { techStackOf } from '../lib/tech-stack.js';

/** Pipeline columns in order, with the label the UI shows. The legacy CLOSED stage isn't one: closing is a status. */
export const STAGES: { id: PipelineStage; label: string }[] = [
  { id: 'APPLIED', label: 'Applied' },
  { id: 'RECRUITER_SCREEN', label: 'Recruiter screen' },
  { id: 'HIRING_MANAGER', label: 'Hiring manager' },
  { id: 'TECHNICAL', label: 'Technical' },
  { id: 'ONSITE', label: 'Onsite' },
  { id: 'OFFER', label: 'Offer' },
];
const isStage = (s: unknown): s is PipelineStage => STAGES.some((x) => x.id === s);

/** How a closed opportunity ended, with the label the UI shows. */
export const OUTCOMES: { id: CloseOutcome; label: string }[] = [
  { id: 'REJECTED', label: 'Rejected' },
  { id: 'NO_RESPONSE', label: 'No response' },
  { id: 'WITHDREW', label: 'I withdrew' },
  { id: 'OFFER_DECLINED', label: 'Declined offer' },
  { id: 'OFFER_ACCEPTED', label: 'Accepted offer' },
  { id: 'OTHER', label: 'Other' },
];
const isOutcome = (o: unknown): o is CloseOutcome => Object.values(CloseOutcome).includes(o as CloseOutcome);

/** Days with no stage change and no interview (scheduled or held) before we ask whether to close a card. */
export const IDLE_DAYS_BEFORE_NUDGE = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

const INCLUDE = {
  documents: { orderBy: { addedAt: 'asc' } },
  interviews: { select: { startAt: true, durationMin: true, createdAt: true, calendarState: true } },
} satisfies Prisma.CompanyInclude;

type CompanyRow = Prisma.CompanyGetPayload<{ include: typeof INCLUDE }>;

/**
 * When the card last saw movement, and whether to ask about closing it. Movement is: the card was added or changed
 * stage, an interview was scheduled, or an interview took place. A card with an interview still to come is never idle.
 */
export function activityOf(c: CompanyRow, now = Date.now()): ActivityView {
  const rounds = c.interviews.filter((i) => i.calendarState !== 'CANCELLED_IN_GOOGLE');
  const endOf = (i: (typeof rounds)[number]) => i.startAt.getTime() + i.durationMin * 60_000;
  const upcoming = rounds.some((i) => endOf(i) > now);
  const last = Math.max(
    c.createdAt.getTime(),
    c.stageChangedAt.getTime(),
    ...rounds.map((i) => i.createdAt.getTime()),
    ...rounds.map(endOf).filter((t) => t <= now),
  );
  const idleDays = Math.max(0, Math.floor((now - last) / DAY_MS));
  const snoozed = c.nudgeSnoozedUntil !== null && c.nudgeSnoozedUntil.getTime() > now;
  const nudge =
    c.status === 'OPEN' && !upcoming && !snoozed && idleDays >= IDLE_DAYS_BEFORE_NUDGE ? 'SUGGEST_CLOSE' : 'NONE';
  return { lastActivityAt: new Date(last).toISOString(), idleDays, nudge };
}

function toView(c: CompanyRow): CompanyView {
  return {
    id: c.id,
    name: c.name,
    stage: c.stage,
    status: c.status,
    stageChangedAt: c.stageChangedAt.toISOString(),
    closedAt: c.closedAt?.toISOString() ?? null,
    closeOutcome: c.closeOutcome,
    closeNotes: c.closeNotes,
    activity: activityOf(c),
    notes: c.notes,
    job: (c.job as Job | null) ?? null,
    highlights: (c.highlights as Highlights | null) ?? null,
    brief: (c.brief as { text: string; generatedAt: string } | null) ?? null,
    briefStatus: c.briefStatus,
    briefError: c.briefError,
    techStack: techStackOf((c.job as Job | null)?.description),
    order: c.sortOrder,
    documents: c.documents.map((d) => ({ id: d.id, name: d.name, text: d.text, addedAt: d.addedAt.toISOString() })),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

/** jsonb columns: undefined = leave alone, null = clear. */
const json = (v: unknown) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

export async function listCompanies(userId: string): Promise<CompanyView[]> {
  const rows = await prisma.company.findMany({ where: { userId }, orderBy: { sortOrder: 'asc' }, include: INCLUDE });
  return rows.map(toView);
}

export async function getCompany(userId: string, id: string): Promise<CompanyView> {
  const row = await prisma.company.findFirst({ where: { id, userId }, include: INCLUDE });
  if (!row) throw httpError(404, 'Company not found');
  return toView(row);
}

export async function createCompany(
  userId: string,
  input: { name?: string; stage?: unknown; notes?: string; job?: Job | null },
): Promise<CompanyView> {
  const name = String(input.name ?? '').trim();
  if (!name) throw httpError(400, 'Company name is required');
  const row = await prisma.company.create({
    data: {
      userId,
      name,
      stage: isStage(input.stage) ? input.stage : PipelineStage.APPLIED,
      notes: input.notes ?? '',
      job: input.job ? json(input.job) : undefined,
      sortOrder: Date.now(),
    },
    include: INCLUDE,
  });
  return toView(row);
}

export interface CompanyPatch {
  name?: string;
  stage?: unknown;
  notes?: string;
  job?: Job | null;
  highlights?: Highlights | null;
  order?: number;
}

const stageError = () => httpError(400, `Unknown stage. Use one of: ${STAGES.map((s) => s.id).join(', ')}`);

export async function updateCompany(userId: string, id: string, patch: CompanyPatch): Promise<CompanyView> {
  if (patch.stage !== undefined && !isStage(patch.stage)) throw stageError();
  if (patch.name !== undefined && !String(patch.name).trim()) throw httpError(400, 'Company name is required');
  // Moving to another stage counts as movement (resets the "close it?" clock).
  const moved = patch.stage !== undefined && (await getCompany(userId, id)).stage !== patch.stage;
  const { count } = await prisma.company.updateMany({
    where: { id, userId },
    data: {
      name: patch.name?.trim(),
      stage: patch.stage as PipelineStage | undefined,
      stageChangedAt: moved ? new Date() : undefined,
      notes: patch.notes,
      sortOrder: patch.order,
      job: patch.job === undefined ? undefined : json(patch.job),
      highlights: patch.highlights === undefined ? undefined : json(patch.highlights),
    },
  });
  if (!count) throw httpError(404, 'Company not found');
  return getCompany(userId, id);
}

export interface CloseInput {
  outcome?: unknown;
  /** How far you got. Defaults to the card's current stage. */
  reachedStage?: unknown;
  /** YYYY-MM-DD or an ISO time. Defaults to now. */
  closedAt?: unknown;
  notes?: unknown;
}

/** Close an opportunity (it leaves the Pipeline but stays in History), or edit a closed one's details. */
export async function closeCompany(userId: string, id: string, input: CloseInput): Promise<CompanyView> {
  if (!isOutcome(input.outcome)) throw httpError(400, `Pick how it ended: ${OUTCOMES.map((o) => o.id).join(', ')}`);
  if (input.reachedStage !== undefined && !isStage(input.reachedStage)) throw stageError();
  let closedAt = new Date();
  if (input.closedAt !== undefined && input.closedAt !== null && input.closedAt !== '') {
    const raw = String(input.closedAt);
    // A bare date means midday local-ish time, so it shows as the same day in any US timezone.
    closedAt = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00Z` : raw);
    if (Number.isNaN(closedAt.getTime())) throw httpError(400, 'closedAt must be a date (YYYY-MM-DD)');
    if (closedAt.getTime() > Date.now() + DAY_MS) throw httpError(400, "closedAt can't be in the future");
  }
  const { count } = await prisma.company.updateMany({
    where: { id, userId },
    data: {
      status: OpportunityStatus.CLOSED,
      stage: input.reachedStage as PipelineStage | undefined,
      closedAt,
      closeOutcome: input.outcome,
      closeNotes: input.notes === undefined ? undefined : String(input.notes).slice(0, 20_000),
      nudgeSnoozedUntil: null,
    },
  });
  if (!count) throw httpError(404, 'Company not found');
  return getCompany(userId, id);
}

/** Put a closed opportunity back on the Pipeline. Its closing notes are kept in case it's closed again. */
export async function reopenCompany(userId: string, id: string): Promise<CompanyView> {
  const current = await getCompany(userId, id);
  const { count } = await prisma.company.updateMany({
    where: { id, userId },
    data: {
      status: OpportunityStatus.OPEN,
      // Legacy cards closed from the old "Closed" column have no real stage; start them at Applied.
      stage: isStage(current.stage) ? undefined : PipelineStage.APPLIED,
      closedAt: null,
      closeOutcome: null,
      stageChangedAt: new Date(),
      nudgeSnoozedUntil: null,
    },
  });
  if (!count) throw httpError(404, 'Company not found');
  return getCompany(userId, id);
}

/** "Keep open": don't suggest closing this card for another IDLE_DAYS_BEFORE_NUDGE days. */
export async function snoozeNudge(userId: string, id: string): Promise<CompanyView> {
  const until = new Date(Date.now() + IDLE_DAYS_BEFORE_NUDGE * DAY_MS);
  const { count } = await prisma.company.updateMany({ where: { id, userId }, data: { nudgeSnoozedUntil: until } });
  if (!count) throw httpError(404, 'Company not found');
  return getCompany(userId, id);
}

export async function deleteCompany(userId: string, id: string): Promise<void> {
  const { count } = await prisma.company.deleteMany({ where: { id, userId } }); // documents and interviews cascade
  if (!count) throw httpError(404, 'Company not found');
}

// ---------- prep documents ----------

export async function addDocument(userId: string, companyId: string, { name, text }: { name?: string; text?: string }) {
  await getCompany(userId, companyId); // must be yours
  const body = String(text ?? '').trim().slice(0, 40_000);
  if (!body) throw httpError(400, 'The document has no text.');
  const [doc] = await prisma.$transaction([
    prisma.companyDocument.create({ data: { userId, companyId, name: String(name || 'Untitled').trim().slice(0, 200), text: body } }),
    prisma.company.update({ where: { id: companyId }, data: { updatedAt: new Date() } }),
  ]);
  return { id: doc.id, name: doc.name, text: doc.text, addedAt: doc.addedAt.toISOString() };
}

export async function deleteDocument(userId: string, companyId: string, docId: string): Promise<void> {
  await prisma.$transaction([
    prisma.companyDocument.deleteMany({ where: { id: docId, companyId, userId } }),
    prisma.company.updateMany({ where: { id: companyId, userId }, data: { updatedAt: new Date() } }),
  ]);
}
