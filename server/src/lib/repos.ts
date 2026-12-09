// Reads a repository (a local folder, or a git URL we clone) and boils it down to a text digest
// that Claude turns into an interview brief: what the project is, the stack, and what *you* did.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, readdir, stat, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

const execFileP = promisify(execFile);

export interface RepoStats {
  files: number;
  languages: [string, number][];
  /** Whether commit history was available. */
  history: 'GIT' | 'NONE';
  commits: number;
  myCommits: number;
  firstDate: string | null;
  lastDate: string | null;
}
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0' }; // fail instead of hanging on a password prompt

async function git(cwd: string, args: string[], timeout = 60_000): Promise<string> {
  const { stdout } = await execFileP('git', args, { cwd, env: GIT_ENV, maxBuffer: 64 * 1024 * 1024, timeout });
  return stdout;
}
async function gitOr(cwd: string, args: string[], fallback = ''): Promise<string> {
  try {
    return await git(cwd, args);
  } catch {
    return fallback;
  }
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

const REMOTE = /^(https?:\/\/|ssh:\/\/|git@)\S+$/i;

/** A git URL (cloned), as opposed to a folder path. */
export const isRemote = (input: string): boolean => REMOTE.test(input.trim());

/**
 * Turn what the user typed into a folder on disk.
 * Local paths are read in place; git URLs are cloned (or updated) under cloneRoot.
 */
export async function resolveRepo(input: string, cloneRoot: string): Promise<{ dir: string; name: string; cloned: boolean }> {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Enter a folder path or a git URL.');

  if (REMOTE.test(raw)) {
    const name = raw.replace(/\/+$/, '').replace(/\.git$/, '').split(/[/:]/).pop() || 'repo';
    const slug = name.replace(/[^\w.-]/g, '-').slice(0, 60);
    const dir = path.join(cloneRoot, `${slug}-${createHash('sha1').update(raw).digest('hex').slice(0, 8)}`);
    if (await isDir(dir)) {
      await gitOr(dir, ['pull', '--ff-only', '--quiet']); // offline? keep the copy we have
    } else {
      await mkdir(cloneRoot, { recursive: true });
      try {
        // Full history (for your commits) without downloading every old file version.
        await git(cloneRoot, ['clone', '--quiet', '--filter=blob:none', '--', raw, dir], 300_000);
      } catch (err) {
        const e = err as { stderr?: string; message: string };
        const why = String(e.stderr || e.message).trim().split('\n').pop();
        throw new Error(`Couldn't clone ${raw}. For a private repo, check that git can clone it from your terminal. (${why})`);
      }
    }
    return { dir, name, cloned: true };
  }

  const dir = path.resolve(raw.replace(/^~(?=$|\/)/, os.homedir()));
  if (!(await isDir(dir))) throw new Error(`Folder not found: ${dir}`);
  return { dir, name: path.basename(dir), cloned: false };
}

// ---------- scanning ----------

const SKIP =
  /(^|\/)(node_modules|\.git|vendor|dist|build|out|target|coverage|\.next|\.nuxt|\.turbo|\.cache|\.venv|venv|env|__pycache__|\.idea|\.vscode|Pods|DerivedData|\.gradle)(\/|$)/;
// Never send these to Claude, even if they're committed.
const SENSITIVE =
  /(^|\/)(\.env(\.[^/]*)?|[^/]*\.(pem|key|p12|pfx|keystore|jks|crt)|id_(rsa|ed25519|ecdsa)[^/]*|[^/]*(secret|credential|password)[^/]*|\.npmrc|\.netrc|\.pypirc)$/i;
const LOCKFILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|Gemfile\.lock|go\.sum|composer\.lock)$/;

const LANGS: Record<string, string> = {
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript',
  py: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', swift: 'Swift', m: 'Objective-C',
  c: 'C', h: 'C', cc: 'C++', cpp: 'C++', hpp: 'C++', cs: 'C#', php: 'PHP', scala: 'Scala', ex: 'Elixir',
  exs: 'Elixir', erl: 'Erlang', clj: 'Clojure', hs: 'Haskell', dart: 'Dart', lua: 'Lua', r: 'R', jl: 'Julia',
  sql: 'SQL', sh: 'Shell', vue: 'Vue', svelte: 'Svelte', html: 'HTML', css: 'CSS', scss: 'CSS', tf: 'Terraform',
  sol: 'Solidity', zig: 'Zig', ml: 'OCaml', fs: 'F#',
};
const CODE_ONLY = new Set(['HTML', 'CSS']);

const MANIFESTS = new Set([
  'package.json', 'pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile', 'Cargo.toml', 'go.mod', 'Gemfile',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'mix.exs', 'pubspec.yaml', 'Package.swift',
  'Dockerfile', 'docker-compose.yml', 'docker-compose.yaml', 'manifest.json', 'Makefile',
]);
const DOC = /(^|\/)(readme|architecture|design|overview)(\.[a-z]+)?$/i;
const ENTRY = /^(main|index|app|server|cli|lib|mod|__main__)\.[a-z]+$/i;

const extOf = (p: string) => p.slice(p.lastIndexOf('.') + 1).toLowerCase();
const langOf = (p: string): string | undefined => (p.includes('.') ? LANGS[extOf(p)] : undefined);
const depth = (p: string) => p.split('/').length;

async function listFiles(dir: string, inGit: boolean): Promise<string[]> {
  let files: string[];
  if (inGit) {
    files = (await gitOr(dir, ['ls-files', '-z'])).split('\0').filter(Boolean);
  } else {
    files = [];
    const stack: string[] = [''];
    while (stack.length && files.length < 20_000) {
      const rel = stack.pop() ?? '';
      let entries;
      try {
        entries = await readdir(path.join(dir, rel), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        const p = rel ? `${rel}/${e.name}` : e.name;
        if (SKIP.test(p)) continue;
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile()) files.push(p);
      }
    }
  }
  return files.filter((f) => !SKIP.test(f) && !SENSITIVE.test(f)).sort();
}

async function readText(dir: string, rel: string, maxChars: number): Promise<string | null> {
  try {
    const file = path.join(dir, rel);
    if ((await stat(file)).size > 1_000_000) return null;
    const text = await readFile(file, 'utf8');
    if (text.slice(0, 8000).includes('\0')) return null; // binary
    return text.length > maxChars ? `${text.slice(0, maxChars)}\n[…truncated…]` : text;
  } catch {
    return null;
  }
}

function range(dates: string[]): { first: string | null; last: string | null } {
  const sorted = dates.filter(Boolean).sort();
  return sorted.length ? { first: sorted[0], last: sorted[sorted.length - 1] } : { first: null, last: null };
}

/** Git history, split into "everyone" and "me" (matched on your git user.email / user.name). */
async function gitHistory(dir: string) {
  const email = (await gitOr(dir, ['config', 'user.email'])).trim().toLowerCase();
  const name = (await gitOr(dir, ['config', 'user.name'])).trim().toLowerCase();
  const isMine = (ae: string, an: string): boolean => Boolean((email && ae === email) || (name && an === name));

  // `-- .` limits history to this folder, in case it's a subfolder of a bigger repo.
  const log = await gitOr(dir, [
    'log', '--no-merges', '-n', '20000', '--date=short', '--format=%ae%x09%an%x09%ad%x09%s', '--', '.',
  ]);
  const commits = log
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ae = '', an = '', date = '', ...subject] = line.split('\t');
      return { mine: isMine(ae.toLowerCase(), an.toLowerCase()), ae: ae.toLowerCase(), date, subject: subject.join('\t') };
    });
  const mine = commits.filter((c) => c.mine);

  // Which files did I change most? Those are the best ones to show Claude.
  const touched = new Map();
  if (mine.length) {
    const raw = await gitOr(dir, [
      'log', '--no-merges', '-n', '3000', '--relative', '--name-only', '--format=%x00%ae%x09%an', '--', '.',
    ]);
    for (const record of raw.split('\0')) {
      const [header = '', ...paths] = record.split('\n');
      const [ae = '', an = ''] = header.split('\t');
      if (!isMine(ae.toLowerCase(), an.toLowerCase())) continue;
      for (const p of paths) if (p) touched.set(p, (touched.get(p) || 0) + 1);
    }
  }

  return {
    identity: [email, name].filter(Boolean).join(' / ') || null,
    total: commits.length,
    contributors: new Set(commits.map((c) => c.ae)).size,
    all: range(commits.map((c) => c.date)),
    mine: { count: mine.length, ...range(mine.map((c) => c.date)) },
    // If none match, show recent history anyway so Claude still learns what the project is about.
    subjects: (mine.length ? mine : commits).slice(0, 200).map((c) => `${c.date} ${c.subject}`),
    subjectsAreMine: mine.length > 0,
    touched: [...touched.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p),
  };
}

/**
 * Build the digest Claude reads. Keeps to ~150k characters so even big repos fit.
 * Returns { digest, stats }.
 */
export async function scanRepo(dir: string, { name, source }: { name: string; source: string }): Promise<{ digest: string; stats: RepoStats }> {
  const inGit = (await gitOr(dir, ['rev-parse', '--is-inside-work-tree'])).trim() === 'true';
  const files = await listFiles(dir, inGit);
  const fileSet = new Set(files);
  const history = inGit ? await gitHistory(dir) : null;

  const langCounts: Record<string, number> = {};
  for (const f of files) {
    const l = langOf(f);
    if (l) langCounts[l] = (langCounts[l] || 0) + 1;
  }
  const languages = Object.entries(langCounts).sort((a, b) => b[1] - a[1]).slice(0, 8);

  const sections = [`# Repository: ${name}\nSource: ${source}`];

  const statLines = [`Files: ${files.length}`, `Languages (by file count): ${languages.map(([l, n]) => `${l} ${n}`).join(', ') || 'unknown'}`];
  if (history) {
    statLines.push(
      `Commits: ${history.total} by ${history.contributors} contributor(s), ${history.all.first || '?'} to ${history.all.last || '?'}`,
      history.mine.count
        ? `My commits (matched on ${history.identity}): ${history.mine.count}, ${history.mine.first} to ${history.mine.last}`
        : `My commits: none matched ${history.identity || '(no git identity configured)'}. Authorship is unknown.`,
    );
  } else {
    statLines.push('Not a git repository, so there is no commit history.');
  }
  sections.push(`## Stats\n${statLines.join('\n')}`);

  const tree = files.slice(0, 400).join('\n') + (files.length > 400 ? `\n[…${files.length - 400} more files…]` : '');
  sections.push(`## File tree\n${tree}`);

  const docs = files.filter((f) => DOC.test(f)).sort((a, b) => depth(a) - depth(b)).slice(0, 4);
  for (const f of docs) {
    const text = await readText(dir, f, 12_000);
    if (text) sections.push(`## ${f}\n${text}`);
  }

  const manifests = files
    .filter((f) => MANIFESTS.has(path.basename(f)) && !LOCKFILE.test(f))
    .sort((a, b) => depth(a) - depth(b))
    .slice(0, 8);
  for (const f of manifests) {
    const text = await readText(dir, f, 4_000);
    if (text) sections.push(`## ${f}\n${text}`);
  }

  if (history?.subjects.length) {
    const label = history.subjectsAreMine ? 'My commit messages (newest first)' : 'Recent commit messages, all authors (newest first)';
    sections.push(`## ${label}\n${history.subjects.join('\n')}`);
  }

  // Source files: the ones I changed most, else the likely entry points.
  const isCode = (f: string): boolean => {
    const l = langOf(f);
    return Boolean(l && !CODE_ONLY.has(l) && fileSet.has(f) && !SENSITIVE.test(f));
  };
  let key = (history?.touched ?? []).filter(isCode);
  if (!key.length) {
    key = files.filter((f) => isCode(f) && ENTRY.test(path.basename(f))).sort((a, b) => depth(a) - depth(b));
  }
  for (const f of key.slice(0, 8)) {
    const text = await readText(dir, f, 6_000);
    if (text) sections.push(`## Source: ${f}\n${text}`);
  }

  let digest = sections.join('\n\n');
  if (digest.length > 150_000) digest = `${digest.slice(0, 150_000)}\n[…digest truncated…]`;

  return {
    digest,
    stats: {
      files: files.length,
      languages,
      history: history ? 'GIT' : 'NONE',
      commits: history?.total ?? 0,
      myCommits: history?.mine.count ?? 0,
      firstDate: history?.mine.first || history?.all.first || null,
      lastDate: history?.mine.last || history?.all.last || null,
    },
  };
}
