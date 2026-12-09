# Releasing

## Cutting a release

1. Make sure everything for the release is merged and `npm run build` passes.
2. In [CHANGELOG.md](CHANGELOG.md), rename **Unreleased** to the new version and date
   (`## [1.0.0] - 2026-12-10`), add a fresh empty **Unreleased** section above it, and update the links at the
   bottom. List any new migrations and `.env` settings under **Migrations**.
3. Commit the changelog, then bump the version. `npm version` updates `package.json` and `package-lock.json`,
   commits, and creates the git tag:
   ```bash
   npm version 1.0.0 -m "Release %s"
   git push origin main --follow-tags
   ```
4. Apply migrations wherever the app runs, before or with the new code:
   ```bash
   neon checkout production && npm run db:deploy && neon checkout dev
   ```
5. Optional: create a GitHub release from the tag with the changelog section as notes:
   `gh release create v1.0.0 --title "v1.0.0" --notes-file <(sed -n '/^## \[1.0.0\]/,/^## \[/p' CHANGELOG.md | sed '$d')`

## Before 1.0.0 (done 2026-12-08)

- [x] Apply the pending migrations to production.
- [x] Real Google round trips: sign in, connect Google Calendar, import an event, add a round to Google Calendar.
- [x] Real Claude calls with API credits: a company summary and "What to highlight".
- [x] Decide whether 1.0.0 includes hosting, or stays a local app for now: **local app**; hosting comes later.

## Later

- [ ] Invite at least one friend (`ALLOWED_EMAILS`, and Google test users) and check they only see their own data.
