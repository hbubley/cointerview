// Project paths. Found by walking up to package.json, so they're the same whether the server runs from source
// (server/src, via tsx) or compiled (server/dist/src, via `npm start`).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function findRoot(start: string): string {
  let dir = start;
  while (!existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`Couldn't find the project root (package.json) above ${start}`);
    dir = parent;
  }
  return dir;
}

export const ROOT = findRoot(path.dirname(fileURLToPath(import.meta.url)));
/** The app version, from package.json (see CHANGELOG.md). */
export const VERSION: string = (JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
export const QUESTIONS_FILE = path.join(ROOT, 'server/questions.json');
export const CLIENT_DIST = path.join(ROOT, 'client/dist');
/** Repos added by git URL are cloned here. */
export const CLONE_ROOT = path.join(path.resolve(ROOT, process.env.DATA_DIR || 'data'), 'repos');
