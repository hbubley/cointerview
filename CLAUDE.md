# Cointerview

Interview tracking + prep app. TypeScript server (Fastify 5 + Prisma 7 on Neon Postgres) + React/Vite client (plain JSX, Tailwind CSS v4). Google sign-in, invite-only; falls back to a single local user when Google isn't configured.

## Commands

- `npm install` — also runs `prisma generate` (client goes to `server/src/generated/prisma`, git-ignored)
- `npm run dev` — server (`tsx watch server/src/index.ts`, :3001) + Vite (:5173, proxies `/api`)
- `npm run build` / `npm start` — UI to `client/dist`, server to `server/dist` (`node server/dist/src/index.js`)
- `npm run typecheck` — strict `tsc` on the server
- `npm run db:deploy` — apply migrations; `npm run db:studio` — browse data; `npm run db:import` — old `data/*.json` → Postgres
- Requires Node 22.12+ (`nvm use 22`). Config in `.env` (see `.env.example`); `neon deploy` / `neon checkout` write the database URLs.

## Architecture

- `server/src/index.ts` — entry. Imports `env.ts` first (loads `.env`), picks the auth mode, refuses to listen off-loopback without sign-in.
- `server/src/app.ts` — Fastify app: JSON-only writes (415 otherwise), `req.user`/`req.userId` set in `onRequest` for every `/api/*`, 401 unless signed in (except `PUBLIC_API`), error handler, routes under `/api`, static UI.
- `server/src/auth/` — `config.ts` (mode GOOGLE/LOCAL, invite lists, roles), `sessions.ts` (cookie token → sha256 in `sessions` table, 30-day sliding), `users.ts` (Google profile → user; first admin sign-in takes over the local user).
- `server/src/routes/` — one Fastify plugin per area: auth, health, profile, companies, interviews, calendar, jobs.
- `server/src/services/` — Prisma data access; **every function takes `userId` and scopes every query to it**.
- `server/src/lib/` — claude (Anthropic SDK, `fallbacks: 'default'`, cached profile block), jobs (job boards), highlights, prep (questions.json, repo briefs), repos, documents (file → text: docx unzip, PDF via `unpdf`), tech-stack, google-calendar.
- `server/prisma/schema.prisma` — the schema. Migrations in `server/prisma/migrations/` (generated SQL, committed).
- `client/src/auth.jsx` — `AuthGate` (sign-in screen, `useAuth`); `api.js` fires `SIGNED_OUT_EVENT` on 401.
- `client/src/components/` — Pipeline (open cards only), History (every opportunity, how far it got), CloseOpportunity (close/edit-details popup and the quiet-card prompt), Calendar, CompanyModals, InterviewForm, JobPicker, Profile, Markdown, Modal.
- **Closing:** a card's `status` (OPEN/CLOSED) is separate from its `stage`; once closed, `stage` means how far you got. `activity.nudge` (computed in `services/companies.ts`, `IDLE_DAYS_BEFORE_NUDGE`) suggests closing cards with no stage change or interview for 4 days and nothing upcoming. The `CLOSED` stage is legacy only.

## Decisions to preserve

- **Record every user-facing change in `CHANGELOG.md` under Unreleased** (Keep a Changelog; SemVer). New migrations and `.env` settings go under **Migrations**. Releases follow `RELEASING.md` (`npm version` tags them).

- **No booleans in the data model or API states — use enums** (`PipelineStage`, `OpportunityStatus`, `CloseOutcome`, `RepoStatus`, `RepoSource`, computed `HighlightsStatus` and `ActivityNudge`, `Role`, `AuthMode`). States grow past two values.
- **Every row has `user_id`; services always filter by it.** Never query by id alone.
- **Local-folder repos are admin-only** and off when `ALLOW_LOCAL_REPOS=false`.
- **Neon:** app uses pooled `DATABASE_URL`; migrations use direct `DATABASE_URL_UNPOOLED` (`prisma.config.ts`). TLS forced to `verify-full` in `db.ts`. Try schema changes on a Neon branch (`neon checkout dev --create`) before production.
- **Migrations:** `prisma migrate dev` needs an interactive terminal. Non-interactively: `prisma migrate diff --from-config-datasource --to-schema server/prisma/schema.prisma --script > server/prisma/migrations/<timestamp>_<name>/migration.sql`, then `npm run db:deploy`. Never edit an applied migration.
- **Paths** come from `server/src/paths.ts` (walks up to package.json) so they work from `src` and `dist`.
- **No LinkedIn.** Job lookup: Greenhouse → Lever → Ashby, **one source at a time**, first hit wins, 15-min cache. Pasted job links go straight to their board (and preselect the job).
- **Claude is only called for highlights, company summaries and repo briefs.** Profile questions, resume/document reading and job lookup must stay token-free.
- **Writes must be `application/json`**; session cookie is `HttpOnly`, `SameSite=Lax` (Secure when `PUBLIC_URL` is https).
- **Styling is Tailwind v4** (`@tailwindcss/vite`, no config file). Colors are `@theme` tokens in `client/src/styles.css` (`bg-panel`, `text-muted`, `border-line`, `text-accent`…); use those, not raw hex. Write utilities in the JSX; only add a class to `@layer components` for something used all over (`btn`, `pill`, `hint`, `panel`, `card`, `pre-text`).
- `.env`, `data/`, `server/dist/`, `server/src/generated/` are git-ignored — never commit them.

## Testing approach

No test framework yet. Changes have been verified by running the compiled server (`npm start`) against a Neon branch with stand-in HTTP servers for Anthropic (`ANTHROPIC_BASE_URL`, read by the SDK), driving it with curl, and checking rows via Prisma. Google sign-in was tested with dummy credentials plus sessions created through the real auth code; a real Google round-trip still needs real OAuth credentials.

## Next (planned)

- Per-user Claude usage tracking and monthly caps (the owner pays)
- Two-way Google Calendar sync (ask for calendar scope only when a user turns it on; app is unverified → 100-user cap)
- Hosting (always-on Node: Render/Railway/Fly)
