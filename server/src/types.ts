// Shapes the API sends to the client. Services turn Prisma rows into these.
// States are enums (from schema.prisma), never booleans, so they can grow past two values.

import type { CalendarLinkState, CloseOutcome, OpportunityStatus, PipelineStage, RepoSource, RepoStatus } from './generated/prisma/enums.js';

export type { CalendarLinkState, CloseOutcome, OpportunityStatus, PipelineStage, RepoSource, RepoStatus };
export type { CompanyBriefStatus } from './generated/prisma/enums.js';
import type { CompanyBriefStatus } from './generated/prisma/enums.js';
import type { TechItem } from './lib/tech-stack.js';

/** Computed, not stored: do the saved highlights match the current profile, job, notes, documents and rounds? */
export type HighlightsStatus = 'NOT_WRITTEN' | 'CURRENT' | 'OUT_OF_DATE';

/** Computed, not stored: should the app ask whether to close this card? */
export type ActivityNudge = 'NONE' | 'SUGGEST_CLOSE';

export interface ActivityView {
  /** The latest of: added, moved to a stage, an interview scheduled, an interview held. */
  lastActivityAt: string;
  /** Whole days since lastActivityAt. */
  idleDays: number;
  nudge: ActivityNudge;
}

export interface Job {
  provider: string; // greenhouse | lever | ashby | manual
  board?: string;
  jobId?: string;
  title: string;
  url?: string;
  location?: string;
  department?: string;
  description?: string;
}

export interface Highlights {
  text: string;
  generatedAt: string;
  inputHash: string;
}

export interface CompanyDocumentView {
  id: string;
  name: string;
  text: string;
  addedAt: string;
}

export interface CompanyView {
  id: string;
  name: string;
  /** While open: the current column. Once closed: how far you got. */
  stage: PipelineStage;
  status: OpportunityStatus;
  stageChangedAt: string;
  closedAt: string | null;
  closeOutcome: CloseOutcome | null;
  closeNotes: string;
  activity: ActivityView;
  notes: string;
  job: Job | null;
  highlights: Highlights | null;
  highlightsStatus?: HighlightsStatus;
  /** Claude-written company summary (written once, in the background). */
  brief: { text: string; generatedAt: string } | null;
  briefStatus: CompanyBriefStatus;
  briefError: string | null;
  /** Technologies the job description mentions (computed, free). */
  techStack: TechItem[];
  order: number;
  documents: CompanyDocumentView[];
  createdAt: string;
  updatedAt: string;
}

export interface InterviewView {
  id: string;
  companyId: string;
  start: string;
  durationMin: number;
  round: string;
  interviewers: string;
  link: string;
  notes: string;
  /** Link to a Google Calendar event: NOT_LINKED, LINKED, or CANCELLED_IN_GOOGLE. */
  calendarState: CalendarLinkState;
  createdAt: string;
  updatedAt: string;
}

export interface StoryView {
  id: string;
  questionId: string | null;
  question: string;
  answer: string;
  updatedAt: string;
}

export interface RepoView {
  id: string;
  input: string;
  name: string;
  source: RepoSource;
  status: RepoStatus;
  error: string | null;
  dir: string | null;
  stats: unknown;
  brief: string | null;
  addedAt: string;
  scannedAt: string | null;
}

export interface ResumeView {
  text: string;
  fileName: string | null;
  updatedAt: string | null;
}

/** An error that carries an HTTP status for Fastify's error handler. */
export function httpError(statusCode: number, message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}
