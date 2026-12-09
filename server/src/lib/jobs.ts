// Job lookup against the free, public (no API key) job board APIs of the three most common applicant tracking
// systems. Sources are tried ONE AT A TIME in a fixed order and the lookup stops at the first one that returns
// jobs. If that wasn't the right company/job, the client asks again with `after=<source>` and the search resumes
// at the next source. Results (including misses) are cached for 15 minutes so "try again" never re-hits an API.

import type { Job } from '../types.js';

export type Source = 'greenhouse' | 'lever' | 'ashby';

export interface JobSummary {
  id: string;
  title: string;
  location: string;
  department: string;
  url: string;
}

type JobDetail = Omit<Job, 'provider' | 'board' | 'jobId'>;

// ----- what we read from each board's JSON -----

interface GreenhouseJob {
  id: number;
  title: string;
  location?: { name?: string };
  departments?: { name?: string }[];
  absolute_url: string;
  content?: string;
}
interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  categories?: { location?: string; team?: string; department?: string };
  descriptionPlain?: string;
  additionalPlain?: string;
  lists?: { text: string; content?: string }[];
}
interface AshbyJob {
  id?: string;
  title: string;
  location?: string;
  department?: string;
  team?: string;
  jobUrl: string;
  isListed?: boolean;
  descriptionPlain?: string;
  descriptionHtml?: string;
}

interface Provider {
  label: string;
  base: () => string;
  listUrl: (base: string, slug: string) => string;
  normalizeList: (data: unknown) => JobSummary[];
  detail: (slug: string, jobId: string) => Promise<JobDetail>;
}

const env = process.env;

const PROVIDERS: Record<Source, Provider> = {
  greenhouse: {
    label: 'Greenhouse',
    base: () => env.JOBS_GREENHOUSE_BASE || 'https://boards-api.greenhouse.io/v1',
    listUrl: (b, slug) => `${b}/boards/${slug}/jobs`,
    normalizeList: (data) =>
      ((data as { jobs?: GreenhouseJob[] }).jobs ?? []).map((j) => ({
        id: String(j.id),
        title: j.title,
        location: j.location?.name || '',
        department: j.departments?.[0]?.name || '',
        url: j.absolute_url,
      })),
    async detail(slug, jobId) {
      const data = await getJson<GreenhouseJob>(`${this.base()}/boards/${slug}/jobs/${encodeURIComponent(jobId)}`);
      if (!data) throw new Error('Job not found on Greenhouse');
      return {
        title: data.title,
        location: data.location?.name || '',
        department: data.departments?.[0]?.name || '',
        url: data.absolute_url,
        description: htmlToText(decodeEntities(data.content || '')), // Greenhouse HTML-escapes content
      };
    },
  },

  lever: {
    label: 'Lever',
    base: () => env.JOBS_LEVER_BASE || 'https://api.lever.co/v0',
    listUrl: (b, slug) => `${b}/postings/${slug}?mode=json`,
    normalizeList: (data) =>
      (Array.isArray(data) ? (data as LeverPosting[]) : []).map((j) => ({
        id: j.id,
        title: j.text,
        location: j.categories?.location || '',
        department: j.categories?.team || j.categories?.department || '',
        url: j.hostedUrl,
      })),
    async detail(slug, jobId) {
      const j = await getJson<LeverPosting>(`${this.base()}/postings/${slug}/${encodeURIComponent(jobId)}`);
      if (!j) throw new Error('Job not found on Lever');
      const lists = (j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content || '')}`).join('\n\n');
      return {
        title: j.text,
        location: j.categories?.location || '',
        department: j.categories?.team || '',
        url: j.hostedUrl,
        description: [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join('\n\n').trim(),
      };
    },
  },

  ashby: {
    label: 'Ashby',
    base: () => env.JOBS_ASHBY_BASE || 'https://api.ashbyhq.com/posting-api',
    listUrl: (b, slug) => `${b}/job-board/${slug}`,
    normalizeList: (data) =>
      ((data as { jobs?: AshbyJob[] }).jobs ?? [])
        .filter((j) => j.isListed !== false)
        .map((j) => ({
          id: j.id || j.jobUrl, // `id` isn't documented; fall back to the job URL
          title: j.title,
          location: j.location || '',
          department: j.department || j.team || '',
          url: j.jobUrl,
        })),
    async detail(slug, jobId) {
      // Ashby has no single-job endpoint; the board list (cached) already has descriptions.
      const { raw } = await fetchBoard('ashby', slug);
      const j = ((raw as { jobs?: AshbyJob[] } | null)?.jobs ?? []).find((x) => (x.id || x.jobUrl) === jobId);
      if (!j) throw new Error('Job not found on Ashby');
      return {
        title: j.title,
        location: j.location || '',
        department: j.department || j.team || '',
        url: j.jobUrl,
        description: j.descriptionPlain || htmlToText(j.descriptionHtml || ''),
      };
    },
  },
};

export const SOURCE_ORDER: Source[] = ['greenhouse', 'lever', 'ashby'];
export const SOURCE_LABELS = Object.fromEntries(SOURCE_ORDER.map((p) => [p, PROVIDERS[p].label])) as Record<Source, string>;
export const isSource = (s: unknown): s is Source => SOURCE_ORDER.includes(s as Source);

// ---------- helpers ----------

async function getJson<T>(url: string): Promise<T | null> {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (res.status === 404 || res.status === 400) return null; // unknown board / job
  if (!res.ok) throw new Error(`Job board request failed (${res.status}) for ${new URL(url).host}`);
  return (await res.json()) as T;
}

const CACHE_TTL = 15 * 60 * 1000;
const cache = new Map<string, { at: number; raw: unknown }>(); // `${provider}:${slug}` -> response

async function fetchBoard(provider: Source, slug: string): Promise<{ raw: unknown; cached: boolean }> {
  const key = `${provider}:${slug}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) return { raw: hit.raw, cached: true };
  const p = PROVIDERS[provider];
  const raw = await getJson<unknown>(p.listUrl(p.base(), slug));
  cache.set(key, { at: Date.now(), raw });
  return { raw, cached: false };
}

const SUFFIXES = new Set(['inc', 'incorporated', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'co', 'company', 'plc', 'gmbh', 'hq']);

/** "Stripe, Inc." -> ["stripe"]; "Scale AI" -> ["scaleai", "scale-ai"] (max 2 guesses per source). */
export function slugCandidates(name: string): string[] {
  const words = String(name)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean);
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1])) words.pop();
  return [...new Set([words.join(''), words.join('-')])].filter(Boolean);
}

/**
 * Recognize a pasted careers or job URL so we can go straight to the right source.
 * jobId is set when the link points at one posting.
 */
export function parseBoardUrl(input: string): { provider: Source; slug: string; jobId?: string } | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  const seg = u.pathname.split('/').filter(Boolean);
  if (/(^|\.)greenhouse\.io$/.test(u.hostname)) {
    // boards.greenhouse.io/<slug>/jobs/<id>, job-boards.greenhouse.io/<slug>/jobs/<id>,
    // boards.greenhouse.io/embed/job_app?for=<slug>&token=<id>
    const embed = seg[0] === 'embed';
    const slug = embed ? u.searchParams.get('for') : seg[0];
    const jobsAt = seg.indexOf('jobs');
    const jobId = embed ? u.searchParams.get('token') : jobsAt >= 0 ? seg[jobsAt + 1] : u.searchParams.get('gh_jid');
    return slug ? { provider: 'greenhouse', slug, jobId: jobId || undefined } : null;
  }
  if (!seg.length) return null;
  // jobs.lever.co/<slug>/<id>[/apply], jobs.ashbyhq.com/<slug>/<id>[/application]
  if (/(^|\.)lever\.co$/.test(u.hostname)) return { provider: 'lever', slug: seg[0], jobId: seg[1] };
  if (/(^|\.)ashbyhq\.com$/.test(u.hostname)) return { provider: 'ashby', slug: seg[0], jobId: seg[1] };
  return null;
}

export interface LookupResult {
  status: 'FOUND' | 'NOT_FOUND';
  provider: Source | null;
  board: string | null;
  jobs: JobSummary[];
  jobId?: string;
  tried: Source[];
  remaining: Source[];
}

/**
 * Find jobs for a company, one source at a time.
 *   company: name or careers/job URL
 *   after:   source to resume after, or undefined to start
 */
export async function lookupJobs(company: string, after?: Source): Promise<LookupResult> {
  const direct = parseBoardUrl(company);
  if (direct && !after) {
    const { raw } = await fetchBoard(direct.provider, direct.slug);
    const jobs = raw ? PROVIDERS[direct.provider].normalizeList(raw) : [];
    return {
      status: jobs.length > 0 ? 'FOUND' : 'NOT_FOUND',
      provider: direct.provider,
      board: direct.slug,
      jobs,
      // The link pointed at one posting: the picker preselects it.
      jobId: direct.jobId && jobs.some((j) => j.id === direct.jobId) ? direct.jobId : undefined,
      tried: [direct.provider],
      remaining: [],
    };
  }

  const start = after ? SOURCE_ORDER.indexOf(after) + 1 : 0;
  const tried: Source[] = [];
  const slugs = slugCandidates(direct?.slug || company);
  for (let i = start; i < SOURCE_ORDER.length; i++) {
    const provider = SOURCE_ORDER[i];
    tried.push(provider);
    for (const slug of slugs) {
      let raw: unknown = null;
      try {
        ({ raw } = await fetchBoard(provider, slug));
      } catch (err) {
        console.warn(`[jobs] ${provider}/${slug}: ${(err as Error).message}`); // treat as a miss, move on
      }
      const jobs = raw ? PROVIDERS[provider].normalizeList(raw) : [];
      if (jobs.length) {
        // First hit: stop here. The client can ask for the next source if it's wrong.
        return { status: 'FOUND', provider, board: slug, jobs, tried, remaining: SOURCE_ORDER.slice(i + 1) };
      }
    }
  }
  return { status: 'NOT_FOUND', provider: null, board: null, jobs: [], tried, remaining: [] };
}

/** The company's own "about us" text from its job board, when the board publishes one (Greenhouse does). Free. */
export async function boardAbout(provider: string, board: string): Promise<string> {
  if (provider !== 'greenhouse') return '';
  const data = await getJson<{ name?: string; content?: string }>(`${PROVIDERS.greenhouse.base()}/boards/${encodeURIComponent(board)}`);
  return data?.content ? htmlToText(decodeEntities(data.content)) : '';
}

export async function getJobDetail(provider: string, board: string, jobId: string): Promise<Job> {
  if (!isSource(provider)) throw Object.assign(new Error(`Unknown job source: ${provider}`), { statusCode: 400 });
  const detail = await PROVIDERS[provider].detail(board, jobId);
  return { ...detail, provider, board, jobId, description: (detail.description || '').slice(0, 40_000) };
}

// ---------- text cleanup ----------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', bull: '•' };

export function decodeEntities(s: string): string {
  return String(s)
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z0-9#]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

export function htmlToText(html: string): string {
  return decodeEntities(
    String(html)
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|ul|ol|section)>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
