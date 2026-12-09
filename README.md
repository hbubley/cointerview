# Cointerview

**TL;DR:** Tracks your job interviews and helps you prepare for each one: a pipeline of companies, a calendar of rounds, and Claude-written notes on what to highlight for each role.

**Version 0.5.0** · [Changelog](CHANGELOG.md) · [Releasing](RELEASING.md)

## Overview

When you're interviewing with several companies at once, every round needs different prep: a different job description, different values, different questions they told you to expect. Cointerview keeps all of it in one place. It learns about you once (resume, stories, code), keeps track of each company and round, and turns that into a short, specific prep sheet per job.

- **Pipeline.** A kanban board of companies, from Applied to Offer. Find the exact job on the company's Greenhouse, Lever or Ashby board, or paste a job link.
- **Calendar.** A month view of your rounds, with a "today" count. Optionally synced both ways with Google Calendar.
- **Company summary.** What the company does, its stage and size, recent news and engineering, written once by Claude with a quick web search.
- **Tech stack.** Languages, frameworks, data and cloud tools read from the job description (no Claude).
- **Prep documents.** Upload or paste what the company sent you. Questions in them are pulled out as "Questions they told you to prepare for".
- **What to highlight.** Claude matches your profile to the job, the company's values and their prep questions: what to lead with, your evidence, a line you could say, and gaps to prepare for.
- **Profile.** Your resume (PDF, Word or text), answers to 30 get-to-know-you questions, and Claude-written briefs of your repos.
- **Invite-only Google sign-in**, with each person's data kept separate. Without sign-in it runs as one local user.

## Screenshots

<!-- TODO: screenshot of the Pipeline board → docs/screenshots/pipeline.png -->
<!-- TODO: screenshot of the Calendar with today's rounds → docs/screenshots/calendar.png -->
<!-- TODO: screenshot of a company popup showing "What to highlight" → docs/screenshots/company.png -->

## Install

You need:
- **Node 22.12+** (`nvm install 22 && nvm use 22`)
- A **Postgres database**. [Neon](https://neon.com)'s free plan works well; see [Neon](#neon).
- An [Anthropic API key](https://console.anthropic.com/settings/keys) **with credits**. API usage is billed separately from a claude.ai subscription.

1. Clone the repo:
   ```bash
   git clone https://github.com/hbubley/cointerview.git
   cd cointerview
   ```
2. Install dependencies (this also generates the Prisma client):
   ```bash
   npm install
   ```
3. Create your settings file and fill it in (see [Configuration](#configuration)), or let `neon deploy` fill in the database part:
   ```bash
   cp .env.example .env
   ```
4. Create the tables:
   ```bash
   npm run db:deploy
   ```

## Usage

```bash
npm run dev
```

The server starts on port 3001 and the UI on http://localhost:5173. If 5173 is taken, Vite picks the next port (5174, …); use the URL it prints. For production, run `npm run build && npm start` and open http://localhost:3001.

### 1. Build your profile (once, then keep adding)

Click the **profile icon** at the top right.

- **Resume.** Upload a PDF, Word (.docx) or text file, or paste it. It's read on the server without Claude (PDFs with [`unpdf`](https://github.com/unjs/unpdf); scanned PDFs have no text, so paste those) and saved as text you can check and edit. The original file isn't kept.
- **Get to know you.** One question at a time from [`server/questions.json`](server/questions.json): your biggest project, what you're proudest of, a failure, a disagreement, and so on. Answer in plain words with numbers where you can, then **Save & next** (⌘↵) or **Skip**. Edit `questions.json` to change the list; changes show up without a restart.
- **Repos.** Add a local folder (`~/code/my-app`) or a git URL (private repos work if `git clone` works from your terminal). The server reads the README, dependency files, the file tree, *your* commit messages and the files you changed most, then Claude writes a brief: what it is, what you built, interesting decisions and likely interview questions. Files that look like secrets (`.env*`, keys, anything named `secret`/`credential`/`password`) are skipped. **Rescan** after you push new work.

### 2. Add companies (Pipeline)

Click **+ Add company**, type the name, click **Find open jobs**, and pick the role you're interviewing for. Drag cards between stages (Applied → Recruiter screen → Hiring manager → Technical → Onsite → Offer → Closed). Click a card to open it:

- **About**: the company summary, refreshed only when you click **Refresh**.
- **Role**: the job, its description and tech stack. Change it any time.
- **Prep documents**: what they sent you, read locally (no Claude tokens).
- **What to highlight**: click **Write my highlights**. They're saved, and marked out of date when your profile, the job, your notes or the documents change, so you can **Rewrite**.
- **Notes** and **Interviews**: click a round to edit it.

**Job lookup.** LinkedIn has no self-serve jobs API, so Cointerview uses the free public job-board APIs behind most tech careers pages, **one at a time, stopping at the first that has jobs**: Greenhouse, then Lever, then Ashby. **Try <next source>** queries only the next one. Results are cached for 15 minutes. The board name is guessed from the company name ("Scale AI, Inc." → `scaleai`, then `scale-ai`), but some companies use something else (Weedmaps' Greenhouse board is `weedmaps77`). **Paste any job link** from their careers page into **Find from link** to go straight to the right board with that job selected. Companies on Workday or other systems need **Enter job manually**.

### 3. Schedule interviews (Pipeline or Calendar)

Add rounds from a card's **+ Interview** button, from the company popup, or from the Calendar's **+ Add interview** (which can also create a new company). They show up in both places. Each round on the Calendar has a **Prep: what to highlight** button that opens its company.

### Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Server (`tsx watch`, restarts on changes) and Vite UI together |
| `npm run build` | Builds the UI (`client/dist`) and compiles the server (`server/dist`) |
| `npm start` | Runs the compiled server, which also serves the built UI |
| `npm run typecheck` | Type-checks the server |
| `npm run db:migrate -- --name what_changed` | After editing the schema: creates a migration and applies it to your dev database |
| `npm run db:deploy` | Applies pending migrations (e.g. to production) |
| `npm run db:studio` | Prisma Studio, a browser view of your data |
| `npm run db:import` | One-time import of the old JSON files (`data/db.json`, `data/profile.json`); safe to re-run |
| `npm run db:copy-user -- you@example.com` | Copies one user's data from `SOURCE_DATABASE_URL` (e.g. a Neon dev branch) into the database in `.env` |

## Configuration

All settings live in `.env` (git-ignored; never commit it). [`.env.example`](.env.example) lists them with comments.

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | Everything. The **pooled** connection string (Neon host ends in `-pooler`). |
| `DATABASE_URL_UNPOOLED` | Migrations. The **direct** connection string. Optional off Neon (`DATABASE_URL` is used). |
| `ANTHROPIC_API_KEY` | Highlights, repo briefs and company summaries. |
| `ANTHROPIC_MODEL` | Optional, default `claude-sonnet-5-5`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Empty = no sign-in, one local user. |
| `ADMIN_EMAILS`, `ALLOWED_EMAILS` | Who may sign in (comma-separated). Admins are always allowed. |
| `TOKEN_ENCRYPTION_KEY` | Google Calendar: encrypts the stored Google token (32 random bytes, base64). |
| `PUBLIC_URL`, `APP_URL` | Where the server and the UI are reachable. Defaults: `http://localhost:PORT` and `http://localhost:5173`. |
| `PORT`, `HOST` | Optional, default `3001` and `127.0.0.1`. |
| `ALLOW_LOCAL_REPOS` | Optional. `false` turns off adding repos by local folder (for a hosted server). |
| `DATA_DIR` | Optional, default `data`. Where repos added by URL are cloned. |

`GOOGLE_CALENDAR_API_BASE`, `GOOGLE_TOKEN_URL` and the SDK's `ANTHROPIC_BASE_URL` point those services at stand-in servers for testing; leave them unset.

### Sign-in

Google sign-in, invite-only. It asks Google only for name, email address and profile photo, so it needs no Google review.

1. In Google Cloud, [create an OAuth client](https://console.cloud.google.com/auth/clients/create) of type **Web application** with two authorized redirect URIs: `http://localhost:3001/api/auth/google/callback` (sign-in) and `http://localhost:3001/api/calendar/callback` (Google Calendar). In production, use the same paths on `https://<your domain>`. A missing or mistyped URI shows up as Google's "Access blocked: This app's request is invalid".
2. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and list people in `ADMIN_EMAILS` (you) and `ALLOWED_EMAILS` (friends). If your UI isn't on port 5173, set `APP_URL`.
3. While the Google app is in *Testing*, only its **test users** can sign in: add them under **Audience**, or **Publish app** (no review needed for these scopes).
4. Restart the server. Its log prints the callback URLs it uses.

How it works:
- **Sessions:** a random token in an `HttpOnly`, `SameSite=Lax` cookie (Secure over https). The database stores only its SHA-256 hash. Sessions last 30 days, extend while in use, and **Sign out** (Profile page) deletes them.
- **Invite-only:** anyone not in `ADMIN_EMAILS` or `ALLOWED_EMAILS` sees "not invited". Unverified Google emails are refused.
- **Your data:** the first time an admin signs in, they take over the local user and everything created before sign-in.
- **Separation:** every row belongs to one user. Local-folder repos are admin-only.
- **Without Google settings** the app runs as one local user, and only on `127.0.0.1`.

### Google Calendar

On the Calendar tab, **Connect Google Calendar** asks for calendar access separately from sign-in, so plain sign-in stays review-free. Then:

- Your Google events show up muted next to your rounds. Events that mention one of your companies, or words like "interview", are highlighted; **+ Add as interview** turns one into a round (time, length, meeting link and attendees filled in).
- Linked rounds follow their event: a moved event moves the round, and a cancelled one marks it **Cancelled in Google Calendar**.
- New rounds can be added to your Google Calendar, and later edits and deletes follow. Cointerview only changes events it created, never someone else's invite.
- **Disconnect** revokes the access and deletes the stored token.

Setup, in the same Google Cloud project as sign-in:
1. [Enable the Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com).
2. [Add the scope](https://console.cloud.google.com/auth/scopes) `.../auth/calendar.events`.
3. Register `http://localhost:3001/api/calendar/callback` on the OAuth client.
4. Set `TOKEN_ENCRYPTION_KEY`: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Changing it means reconnecting.

Calendar access is a "sensitive" Google scope: until Google reviews the app, people see an "unverified app" warning (**Advanced → Go to Cointerview**), and at most 100 users can ever connect.

### Neon

The project is linked to Neon with the Neon CLI (`npm i -g neon`). [`neon.ts`](neon.ts) declares the services.

```bash
neon login       # once, in a browser
neon deploy      # applies neon.ts and writes DATABASE_URL and DATABASE_URL_UNPOOLED into .env
npm run db:deploy
```

- The app uses the **pooled** `DATABASE_URL`; migrations use the **direct** `DATABASE_URL_UNPOOLED` (see `prisma.config.ts`). TLS certificates are always verified (`sslmode=verify-full`).
- Try risky schema changes on a branch first: `neon checkout dev --create`, migrate, check, then deploy to production. New branches expire after 7 days.
- Neon's free plan pauses an idle database after 5 minutes; the first request after that takes about a second longer.

## Tech stack

- **Server:** TypeScript, [Fastify](https://fastify.dev) 5, [Prisma](https://www.prisma.io) 7 with node-postgres, Postgres on [Neon](https://neon.com)
- **UI:** React 19, Vite 7, [Tailwind CSS](https://tailwindcss.com) v4
- **AI:** Claude through the official Anthropic SDK, with Anthropic's server-side web search for company summaries and highlights
- **Document reading:** [`unpdf`](https://github.com/unjs/unpdf) (Mozilla's PDF.js) for PDFs; .docx is unzipped and read directly
- **Job boards:** the public, keyless Greenhouse, Lever and Ashby job-board APIs
- **Google:** OAuth for sign-in, and the Google Calendar API

## Data flow

```mermaid
flowchart LR
  UI["React UI<br/>(client/)"] -- "JSON /api requests" --> API["Fastify server<br/>(server/src/app.ts)"]
  API -- "users, companies, rounds,<br/>profile, highlights" --> DB[("Neon Postgres<br/>via Prisma")]
  API -- "company name or job link" --> Boards["Greenhouse / Lever / Ashby<br/>job-board APIs"]
  Boards -- "open jobs + descriptions" --> API
  API -- "profile, job,<br/>prep docs" --> Claude["Anthropic API<br/>(+ web search)"]
  Claude -- "highlights, company summary,<br/>repo briefs" --> API
  API -- "sign-in, calendar events" --> Google["Google OAuth +<br/>Calendar API"]
  Google -- "profile, events" --> API
  API -- "clone + read" --> Repos["Your repos<br/>(local folder or git URL)"]
```

Resumes and prep documents are turned into text on the server; job lookup, profile questions and document reading never call Claude.

## Where Claude tokens are spent

| Action | When | What's sent |
|---|---|---|
| What to highlight | Once per job, when you click it | Profile, job, prep documents, notes, plus up to 3 web searches |
| Repo brief | Once per repo, when added or rescanned | A digest of the repo |
| Company summary | Once per company, when added (or **Refresh**) | Company name, the role and an excerpt of the job description, plus up to 3 web searches |
| Job lookup, profile questions, resume and document reading | Never | Nothing |

## Your data and privacy

- **In Postgres:** your profile (resume text, answers, repo briefs), companies, jobs, prep documents, highlights and rounds.
- **On disk in `data/` (git-ignored):** clones of repos you added by URL, and the old JSON files if you had them.
- **Resumes and documents** are read into text on the server; the uploaded files aren't kept.
- The server accepts only JSON writes, so other websites can't drive it.
- Data leaves your computer only to your database, to Anthropic for the actions above, to the job boards when you look up a company, and to Google for sign-in and Google Calendar.

## Project structure

```
server/
  prisma/schema.prisma      Database schema; prisma/migrations/ holds the generated SQL
  questions.json            The get-to-know-you questions (edit freely)
  scripts/                  import-json.ts (old JSON files), copy-user.ts (copy a user between databases)
  src/
    index.ts                Starts the server (loads .env first via env.ts)
    app.ts                  Fastify app: JSON-only writes, the signed-in user, 401s, errors, routes, built UI
    auth/                   config (sign-in mode, invites, roles), sessions, users (Google profile → user)
    db.ts                   Prisma client (pooled DATABASE_URL, strict TLS); local user
    routes/                 auth, health, profile, companies, interviews, calendar, jobs
    services/               companies, company-brief, interviews, calendar, profile
    lib/                    claude, jobs (job boards), highlights, prep (questions, repo briefs),
                            repos, documents (file → text), tech-stack, google-calendar
client/
  vite.config.js            Tailwind plugin; proxies /api → :3001
  src/styles.css            Tailwind: theme colors (@theme), base styles, shared classes (btn, pill, panel, card…)
  src/App.jsx               Views and popups
  src/components/           Pipeline, Calendar, CompanyModals, InterviewForm, JobPicker, Profile,
                            Markdown, Modal
neon.ts                     Neon services and branch policy
prisma.config.ts            Prisma CLI config (schema, migrations, direct database URL)
```

**Database notes.** [`server/prisma/schema.prisma`](server/prisma/schema.prisma) is the source of truth. Every row belongs to a user. States are enums, never booleans (`PipelineStage`, `RepoStatus`, `RepoSource`). To change the schema, edit `schema.prisma`, run `npm run db:migrate -- --name what_changed`, review and commit the SQL in `server/prisma/migrations/`, and apply it elsewhere with `npm run db:deploy`. Don't edit a migration that's already been applied.

## Known limits

- PDFs over 50 pages, and scanned PDFs (images without text), can't be read; upload Word or text, or paste.
- Prep documents sent to Claude are capped at about 30k characters per company; earlier rounds at about 12k.
- Lever's EU-hosted boards (`api.eu.lever.co`), Workday and SmartRecruiters aren't searched.
- Without Google sign-in configured, the server only listens on `127.0.0.1` (it refuses to start otherwise).
- Adding repos by local folder only works when the server runs on your computer.
- Not hosted yet; per-user Claude usage limits and hosting are next.
