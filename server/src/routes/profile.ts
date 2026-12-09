// Your profile: resume, get-to-know-you answers, and repos (scanned in the background).
import path from 'node:path';
import { rm } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import { config } from '../env.js';
import { CLONE_ROOT } from '../paths.js';
import { documentToText } from '../lib/documents.js';
import { nextQuestion, writeRepoBrief } from '../lib/prep.js';
import { isRemote, resolveRepo, scanRepo } from '../lib/repos.js';
import { claudeConfigured } from '../lib/claude.js';
import * as profile from '../services/profile.js';
import { httpError } from '../types.js';


const requireClaude = () => {
  if (!claudeConfigured()) throw httpError(400, 'ANTHROPIC_API_KEY is not set on the server');
};

/** Clone/read a repo, build its digest and have Claude write the brief. Runs in the background. */
async function scanJob(userId: string, id: string): Promise<void> {
  try {
    const repo = await profile.getRepo(userId, id);
    if (!repo) return;
    await profile.updateRepo(userId, id, { status: repo.source === 'GIT_URL' ? 'CLONING' : 'READING_FILES', error: null });
    const { dir, name } = await resolveRepo(repo.input, CLONE_ROOT);
    if (!(await profile.updateRepo(userId, id, { name, dir, status: 'READING_FILES' }))) return; // removed meanwhile
    const { digest, stats } = await scanRepo(dir, { name, source: repo.input });
    if (!(await profile.updateRepo(userId, id, { stats, status: 'WRITING_BRIEF' }))) return;
    const brief = await writeRepoBrief(digest);
    await profile.updateRepo(userId, id, { brief, status: 'READY', error: null, scannedAt: new Date() });
  } catch (err) {
    console.error(`[repo scan ${id}]`, (err as Error).message);
    await profile.updateRepo(userId, id, { status: 'FAILED', error: (err as Error).message }).catch(() => {});
  }
}

export async function profileRoutes(app: FastifyInstance) {
  app.get('/profile', async (req) => profile.getProfile(req.userId));

  // Next question from server/questions.json. No Claude call.
  app.post<{ Body: { skip?: unknown } }>('/profile/next-question', async (req) => {
    const { stories } = await profile.getProfile(req.userId);
    const skip = Array.isArray(req.body.skip) ? req.body.skip.map(String) : [];
    return nextQuestion(stories, skip);
  });

  // Resume: upload a file (base64 in JSON; read on the server, no Claude) or save pasted/edited text.
  app.post<{ Body: { fileName?: string; dataBase64?: string } }>(
    '/profile/resume/upload',
    { bodyLimit: 12_000_000 },
    async (req) => {
      const fileName = String(req.body.fileName ?? '');
      const text = await documentToText({ fileName, dataBase64: req.body.dataBase64 });
      return profile.setResume(req.userId, { text, fileName: fileName.slice(0, 200) || null });
    },
  );

  app.post<{ Body: { text?: string; fileName?: string | null } }>('/profile/resume', async (req) => {
    const current = (await profile.getProfile(req.userId)).resume;
    return profile.setResume(req.userId, { text: req.body.text, fileName: req.body.fileName ?? current?.fileName ?? null });
  });

  app.post<{ Body: { question?: string; answer?: string; questionId?: string | null } }>('/profile/stories', async (req) =>
    profile.addStory(req.userId, req.body),
  );

  app.post<{ Body: { id: string; question?: string; answer?: string } }>('/profile/stories/update', async (req) =>
    profile.updateStory(req.userId, req.body.id, req.body),
  );

  app.post<{ Body: { id: string } }>('/profile/stories/delete', async (req) => {
    await profile.deleteStory(req.userId, req.body.id);
    return { ok: true };
  });

  // Add a repo by local folder path or git URL. Scanning happens in the background; poll GET /profile.
  app.post<{ Body: { input?: string } }>('/profile/repos', async (req) => {
    requireClaude();
    const input = String(req.body.input ?? '').trim();
    if (!input) throw httpError(400, 'Enter a folder path or a git URL.');
    const source = isRemote(input) ? 'GIT_URL' : 'LOCAL_FOLDER';
    // A local folder means the server's own disk: only when allowed, and only for admins.
    if (source === 'LOCAL_FOLDER' && (!config.allowLocalRepos || req.user?.role !== 'ADMIN')) {
      throw httpError(400, 'Add repos by git URL (e.g. https://github.com/you/project).');
    }
    const existing = await profile.findRepoByInput(req.userId, input);
    if (existing && profile.SCAN_IN_PROGRESS.includes(existing.status)) return existing;
    const repo = existing ? await profile.updateRepo(req.userId, existing.id, { status: 'QUEUED', error: null }) : await profile.addRepo(req.userId, input, source);
    if (!repo) throw httpError(404, 'Repo not found');
    void scanJob(req.userId, repo.id);
    return repo;
  });

  app.post<{ Body: { id: string } }>('/profile/repos/rescan', async (req) => {
    requireClaude();
    const repo = await profile.getRepo(req.userId, req.body.id);
    if (!repo) throw httpError(404, 'Repo not found');
    if (!profile.SCAN_IN_PROGRESS.includes(repo.status)) {
      await profile.updateRepo(req.userId, repo.id, { status: 'QUEUED', error: null });
      void scanJob(req.userId, repo.id);
    }
    return profile.getRepo(req.userId, repo.id);
  });

  app.post<{ Body: { id: string } }>('/profile/repos/delete', async (req) => {
    const repo = await profile.getRepo(req.userId, req.body.id);
    if (repo) {
      await profile.deleteRepo(req.userId, repo.id);
      // Remove our clone, never a folder the user pointed us at.
      if (repo.source === 'GIT_URL' && repo.dir && path.dirname(repo.dir) === CLONE_ROOT) await rm(repo.dir, { recursive: true, force: true });
    }
    return { ok: true };
  });
}
