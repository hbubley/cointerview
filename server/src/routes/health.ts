import type { FastifyInstance } from 'fastify';
import { claudeConfigured } from '../lib/claude.js';
import { VERSION } from '../paths.js';

export async function healthRoutes(app: FastifyInstance) {
  app.get('/health', async () => ({
    ok: true,
    version: VERSION,
    claude: claudeConfigured() ? 'CONFIGURED' : 'MISSING_KEY',
  }));
}
