// Prisma CLI configuration (Prisma 7: the database URL lives here, not in schema.prisma).
import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile('.env'); // Node's built-in .env loader; no dotenv needed
} catch {
  // no .env (e.g. in production, where DATABASE_URL comes from the host)
}

// Migrations need a direct connection, not Neon's pooler (PgBouncer in transaction mode can't hold the session
// state migrations use). `neon deploy` / `neon env pull` writes both: DATABASE_URL (pooled, used by the app) and
// DATABASE_URL_UNPOOLED (direct, used here). Elsewhere (e.g. local Postgres), DATABASE_URL alone is fine.
export default defineConfig({
  schema: 'server/prisma/schema.prisma',
  migrations: { path: 'server/prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '' },
});
