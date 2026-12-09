# Changelog

All notable changes to Cointerview are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html):

- **MAJOR** (2.0.0): a change that needs action from people running it, such as a migration that rewrites data,
  a renamed or removed `.env` setting, or a changed API.
- **MINOR** (1.1.0): new features that work without extra steps (new migrations that only add tables or columns
  are fine; they're applied with `npm run db:deploy`).
- **PATCH** (1.0.1): fixes only.

Add every change under **Unreleased** as you make it. See [RELEASING.md](RELEASING.md) for how a release is cut.

## Unreleased

### Added
- **Close opportunity.** Record how it ended (rejected, no response, withdrew, declined or accepted an offer,
  other), how far you got, the date and notes. The card leaves the Pipeline but stays in History, and you can edit
  the details or **Reopen** it from its popup. Close from a card's **Close** button or the company popup.
- **Quiet cards.** After 4 days with no stage change and no interview scheduled or held (and none coming up), the
  card shows "Quiet for N days" and the Pipeline asks whether to close it: **Close opportunity**, **Keep open**
  (asks again in 4 days) or **Later** (asks again next visit).
- **History** tab: every opportunity, open and closed, with how far each got, how it ended, its dates and rounds,
  and a "how far you got" count per stage.
- A favicon: the Cointerview ◐ mark in the app's green, so the tab is easy to spot.

### Changed
- The Pipeline's **Closed** column is gone; closing is now an action that keeps how far you got.
- `POST /api/companies/:id/close`, `/reopen` and `/snooze` are new; `GET /api/companies` also returns `outcomes`,
  `nudgeAfterDays`, and per card `status`, `closedAt`, `closeOutcome`, `closeNotes`, `stageChangedAt` and `activity`.
  Setting a card's stage to `CLOSED` is no longer allowed.

### Migrations
- `20261209120000_close_opportunity` adds the card's status, closing details, stage-change time and snooze time.
  It sets the stage-change time of existing cards to their last edit, and closes cards in the old **Closed** column
  (outcome "Other", how far they got "Not recorded"). Apply with `npm run db:deploy`.

## 1.0.0 - 2026-12-08

First production release, as a local app (hosting comes later).

### Added
- This changelog, `RELEASING.md`, and the app version shown on the Profile page and in `GET /api/health`.

### Changed
- The UI is styled with **Tailwind CSS v4** instead of a hand-written stylesheet. It should look the same.
- The app opens on the Pipeline. Calendar rounds have a **Prep: what to highlight** button.

### Removed
- **Imported meeting notes**: the Recordings tab, attaching notes to rounds, and the "earlier rounds" section of
  What to highlight. The `/api/granola/notes` and `/api/meetings/*` endpoints are gone.

### Migrations
- `20261207120000_remove_granola` drops the `meetings` table and `meeting_source` enum, **deleting every stored
  meeting note**. Run `npm run db:deploy`.
- The `GRANOLA_API_KEY` setting is no longer used; remove it from `.env`.

## 0.5.0 - 2026-12-05

### Added
- **Google Calendar sync.** A separate "Connect Google Calendar" consent (`calendar.events`). Google events show up
  next to your rounds; "+ Add as interview" turns an event into a round (time, length, meeting link, attendees),
  with a "+ New company" option that guesses the name from the event title. Linked rounds follow their event
  (moves sync; cancellations mark the round *Cancelled in Google Calendar*). New rounds can be added to Google
  Calendar, and later edits and deletes follow, for events Cointerview created only.
- **Company summary** on every card, written once in the background by Claude with a short web search (what they
  do, business, stage and size, recent news, engineering), and refreshable.
- **Tech stack** of the role, read from the job description without Claude, shown grouped in the company popup
  and as chips on Pipeline cards.
- Pipeline cards show a green **✓ Complete** once all of their rounds are over.
- The server log lists both Google redirect URIs to register.

### Changed
- Pipeline, Calendar and Profile scroll as a whole page.

### Security
- Google refresh tokens are stored encrypted (AES-256-GCM, `TOKEN_ENCRYPTION_KEY`); disconnecting revokes them.

### Migrations
- `20261206000000_google_calendar`, `20261207000000_company_brief`. New `.env` setting: `TOKEN_ENCRYPTION_KEY`.

## 0.4.0 - 2026-12-04

### Added
- **Invite-only Google sign-in** (OAuth with PKCE; `openid email profile` only, so no Google review). Admins
  (`ADMIN_EMAILS`) and invited people (`ALLOWED_EMAILS`); unverified Google emails are refused. Sign-in screen,
  your photo on the profile button, and sign out on the Profile page.
- Sessions in a database table, 30 days and extended while in use. Roles (`ADMIN` / `MEMBER`).
- The first admin to sign in takes over the local user and its data.

### Changed
- PDFs are read with `unpdf` (Mozilla's PDF.js) instead of macOS PDFKit, so it works on any operating system;
  50-page limit.
- Granola and adding repos by local folder are admin-only.

### Security
- Only the SHA-256 hash of the session token is stored; the cookie is `HttpOnly` and `SameSite=Lax`.
- Without Google sign-in configured, the server refuses to listen on anything but `127.0.0.1`.

### Migrations
- `20261205120000_google_sign_in`. New `.env` settings: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
  `ADMIN_EMAILS`, `ALLOWED_EMAILS`, `PUBLIC_URL`, `APP_URL`.

## 0.3.0 - 2026-12-04

### Changed
- **Server rebuilt in TypeScript** (strict) with **Fastify**, and data moved from JSON files to **Postgres on
  Neon** through **Prisma 7**. Every row belongs to a user. States are enums, never booleans.
- Claude calls use the Anthropic TypeScript SDK with server-side fallbacks; your profile is sent as a cached block.

### Added
- **Meeting notes attach to rounds**, one per round. Linking notes with no scheduled round creates one.
  Earlier rounds feed "What to highlight".
- `npm run db:import` copies the old `data/*.json` files into Postgres.

### Migrations
- `20261205000000_init`. New `.env` settings: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`.

## 0.2.0 - 2026-12-04

### Added
- **Pipeline** (Kanban board of companies) with job lookup on Greenhouse, Lever and Ashby, one board at a time,
  or from a pasted job link.
- **Calendar** with today's interviews.
- **Profile**: resume upload, 30 get-to-know-you questions, and Claude-written briefs of your repos.
- **What to highlight** for each job, and **prep documents** from the company with the questions found in them.

## 0.1.0 - 2026-12-04

### Added
- First version.

