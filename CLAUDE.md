# Sarvis

Sarvis helps people track their grocery spending and see how ethical the companies behind their purchases are. Users scan receipts, or search for and add products by hand. The app matches each item to a product, brand and parent company, shows an ethical rating, saves the user's history, and links to articles (good and bad) about those companies. A planned feature recommends ethical alternatives at a similar or lower price.

An admin portal manages the data: direct database access, bulk product import, AI-assisted company scoring, and scrapers that build a catalog of products and prices at local grocery stores.

**The catalog is the core of the product.** Companies, brands, products and store prices need to be accurate, and there needs to be a lot of them. When trade-offs come up, data quality and coverage win.

## Folders

- **This folder** holds the rebuild. All new work goes here.
- **The legacy app** lives at the path in `.claude/settings.json` (`additionalDirectories`). It is reference only. You can read it and run it for comparisons, but never edit it. Its old names ("ethical-app", "Conscious Curator") become "Sarvis" in the rebuild.

## Working from the plan

Usage is limited, so work happens in small, resumable sessions.

| File | Purpose |
|---|---|
| `docs/PLAN.md` | Phased task list: open work in run order, plus a one-line **Done** list. The single source of truth for what comes next. Its "How this file works" section sets the format (the Control Center dashboard parses it). |
| `CONTROL_CENTER.md` | How to write tasks for the Control Center dashboard, which can run several at once. |
| `docs/PLAN_ARCHIVE.md` | Full text of finished tasks and finished phases' rules. Read only when you need a finished task's detail. |
| `docs/PROGRESS.md` | Session log, newest entry first. Read the top entry at the start of every session. |
| `docs/DECISIONS.md` | Short records of architecture and data decisions and the reasons for them. |
| `docs/legacy/` | Spec, theme and schema of the legacy app. |
| `docs/baseline/` | Screenshots of the legacy app, used as visual targets. |
| `docs/catalog/` | Catalog sources, research and pipeline notes. |

Rules:

- When you write or change tasks, follow `CONTROL_CENTER.md` and "How this file works" in `PLAN.md`.
- Before you start a task, read its full text and its phase's rules in `docs/PLAN.md`, also when the dashboard gave you the task: its prompt leaves out the phase's rules and cuts long tasks.
- **In a separate work folder** (the dashboard's prompt says so), other tasks are running beside you. Stay within the task's **Files**. Don't tick the plan or edit the shared documents: write what belongs in them in `docs/notes/<ID>.md`. Don't merge, push or apply a migration to the hosted project. The local stack is shared: run checks with `node scripts/local-stack.mjs --fresh <command>`, never `supabase stop` or a bare `supabase db reset`. A merge task does all of that later ("Running at the same time" in `PLAN.md`). This replaces the "tick it" steps in the rule below that starts "A task is done only when".
- **Committing, pushing and merging are automatic** (owner, 2026-12-21, D-180); don't ask and don't leave them for the owner. A task that runs alone commits, merges its branch into `main` and pushes. A task in a work folder only commits; the group's merge task merges and pushes. A session that changes files outside a task (the plan, docs, a fix I asked for) commits and pushes them before it ends. Where `CONTROL_CENTER.md` says the owner merges, this rule wins. Still ask before a force-push, a history rewrite, or anything that might contain secrets or personal data (the repo is public), and never push work whose checks fail.
- Do one task per session unless I say otherwise. `/next` starts a task and `/handoff` saves state if a session ends mid-task.
- Don't do work that isn't in the plan. If you find something that's needed, add it to `PLAN.md` as a new task and tell me.
- A task is done only when its verification passes. Then tick it in `PLAN.md`, move its full text to `PLAN_ARCHIVE.md`, add an entry to `PROGRESS.md`, and commit.
- If a decision is mine to make (cost, legal, product direction), stop and ask instead of guessing.
- Keep chat output short. Put detail in the docs files, not in the conversation.

## Environment

- **OS:** Windows. Use forward slashes in code paths, and keep npm scripts cross-platform (no `rm -rf`; use `rimraf` or Node).
- **Mobile testing:** Android emulator only. There is no iOS simulator on Windows.
- **Budget:** free tiers only.
  - Supabase free tier: 500 MB database, 1 GB storage, and the project pauses after a week without activity.
  - GitHub Actions: free minutes only.
  - OpenRouter: has a hard spend cap.
  - Flag anything that would cost money before adding it.

## Commands

The everyday commands. **Everything else is in `docs/COMMANDS.md`:** the `check:*` scripts, each source's run command, the derived jobs, the `eval` and `match` commands, the edge-function deploy, the GitHub workflows, raw cleanup and the ODbL export. Read it before pipeline or catalog work. When a command is added or changed, update `docs/COMMANDS.md` (and this table only if the command is listed here).

| Task | Command |
|---|---|
| Install | `npm install` (from the repo root; installs all workspaces). On a clean checkout or in CI: `npm ci`. Copy `.env.example` to `.env` and fill it in before running the app or the pipeline (the e2e needs no `.env`). |
| Start web | `npm run web` (Expo web at http://localhost:8081). The app scripts load the repo-root `.env` (Expo alone only reads `app/.env`). |
| Start Android | `npm run android` (emulator must be running; check with `adb devices`; opens in Expo Go). With Metro already running: `adb reverse tcp:8081 tcp:8081`, then `adb shell am start -a android.intent.action.VIEW -d exp://127.0.0.1:8081/--/<route> host.exp.exponent` (e.g. `/--/dev/gallery`). The older `exp://10.0.2.2:8081` URL can reopen a stale cached bundle. |
| Typecheck / lint | `npm run typecheck` / `npm run lint` (format: `npm run format`, check only: `npm run format:check`) |
| Unit tests | `npm test` (Vitest, all workspaces) |
| E2E (web) | `npm run e2e` (Playwright, Chromium, 390 × 844) runs on the **local stack only** (P6.14, D-167): Docker, `supabase start`, `supabase db reset --local`, `npm run seed:local` first. It reads no `.env`: it takes the stack's demo keys from `supabase status`, exports the web app against it to `.e2e-dist` and serves it on :8082, refuses to run if the export names the hosted project, and global setup creates the e2e users (one admin) in the local auth service. Runs the app specs with 4 workers, then the `admin-*` specs with 2 (`E2E_ADMIN_WORKERS` overrides), then the `dev` project (`gallery.spec`) against a Metro it starts on :8083; always all three, prints the time per project, and fails if any failed (`scripts/e2e.mjs`, D-137, D-141; with spec files named, `npm run e2e -- e2e/admin-gate.spec.ts`, a project that has none of them passes). `E2E_METRO=1 npm run e2e -- <spec>` runs everything against that Metro, for debugging one spec. A bare `npx playwright test` is refused. A running Metro on :8081 is left alone, and running the e2e while CI runs is fine. Report: `npx playwright show-report` |
| Create a test user | `npm run dev:test-user -- --email <email> --password <8+ chars> [--name <name>] [--role user\|admin]` (confirmed user on the **local stack only**, P6.15; idempotent; `--role admin` opens `/admin` on web). To make a real person an admin on the hosted project: `npm run admin:set-role -- --email <email> --role admin` (they sign up in the app first) |
| Use the local stack beside other tasks | `node scripts/local-stack.mjs --fresh <command>` resets it to this folder's migrations, loads the seed and runs the command in one turn; it waits while another folder uses the stack (one lock, P7.32). `node scripts/local-stack.mjs --web` starts this folder's app on the local stack on a free port (8084 to 8086); stop it when done, because it keeps the others waiting |
| Generate Supabase types | `node scripts/local-stack.mjs --fresh npm run db:types` (generated from the local stack, which replays the migrations; CI fails if the file differs; see `supabase/README.md`) |
| Run a scraper on a sample | `npm run pipeline -- run <source> --sample N` (the project `PIPELINE_TARGET` names: `dev` in `.env`, or `local` through `node scripts/local-stack.mjs <command>`; no default, and the URL must match, D-165; add `--dry-run` to fetch, parse and validate without writing catalog rows or raw files; without `--sample`, `--mode full\|delta`). `npm run pipeline -- --help` lists the sources. Exit code 0 completed, 2 completed with errors, 1 failed, 130 cancelled |
| Run a derived job | `npm run pipeline -- job <name> [--sample N] [--dry-run]` (`PIPELINE_TARGET`'s project; reads our own tables, only the rows that still need work, so an interrupted run resumes and a re-run changes nothing; same exit codes as `run`). The jobs and what each one does are in `docs/COMMANDS.md` |
| SQL tests | `npm run test:sql` (every `supabase/tests/*.sql` on the local stack: Docker running, `supabase start`, then `supabase db reset --local`; CI runs them on every push). Each file is one transaction that ends in `rollback`; every row of the last select must be `ok`. The `[dev-data]` checks (timings and counts on the real catalog) are skipped locally (see `supabase/README.md`) |
| Pipeline write checks | `npm run <check> --workspace @sarvis/pipeline` for `check:writers`, `check:raw`, `check:admin-decisions`, `check:off-lookup` and `e2e` (local stack only: `supabase start` first; each runs through `scripts/local-stack.mjs` and refuses any other target; ~5 to 15 s each; CI's `local-stack` job runs them on every push, P6.12) |

## Verifying your work

Never report a UI change as done from reading the code alone.

- **Web:** start the dev server and open the page with the Playwright MCP. Take a screenshot and check for console errors. Use the chrome-devtools MCP for console and network detail.
- **Android:** confirm the emulator is running and the app is open, then screenshot and tap through the changed flow with the mobile MCP.
- **Rebuilt screens:** compare against `docs/baseline/`. The look must match the legacy theme in `docs/legacy/THEME.md` unless the plan says otherwise.
- **Tests run on the local stack only** (P6.15, D-168): no test user, fixture row or test run on the hosted project. Its read-only checks run after the daily OFF run (`Hosted DB checks`).
- **Data and scraper work:** run against a small sample (code that writes is tested on the local stack first; a sample on the hosted project is a real import). Report row counts, show a few example records, and run the validation checks. Report failures honestly.
- Add a `testID` to every interactive element so the tools can find it.
- Save working screenshots to `.screenshots/` (gitignored). Only baselines go in `docs/`.

## Conventions

- **App:** Expo SDK 54, Expo Router, TypeScript in strict mode. Use one codebase for the mobile and web user app unless `DECISIONS.md` says otherwise.
- **Styling:** reuse the legacy colour theme and component look. Rebuild cleanly; don't redesign.
- **Supabase:**
  - Every schema change is a SQL migration file in `supabase/migrations/`.
  - Apply migrations only to the dev project (the hosted project, `supabase-dev` MCP). Never write to the legacy project.
  - The hosted project holds only real data: tests, test users and fixtures go on the local stack (`supabase start`).
  - Enable RLS on every table.
  - Regenerate TypeScript types after each schema change.
- **Keys:** companies and brands use slugs as stable, human-readable keys.
- **OpenRouter:**
  - All calls go through one server-side module. The API key never reaches the client.
  - Use a cheap model by default and make the model configurable.
  - Validate structured JSON output with zod.
  - Log tokens and cost per call.
  - Provide a mock mode for tests.
- **Secrets:** keep them in `.env` (gitignored) and keep `.env.example` up to date. Never print secret values.
- **Code changes:** extend existing modules instead of creating duplicate services. Prefer small, targeted changes.

## Catalog and data rules

- **Provenance:** every fact (product, price, ownership link, score, article) stores its source URL, its `fetched_at` time, and the method that produced it: scraper name and version, AI model and rubric version, or manual entry.
- **Raw data:** save raw scraper responses (compressed) to storage before parsing, so parsers can be re-run without fetching again.
- **Imports:** use idempotent upserts keyed on stable IDs (UPC/GTIN, store SKU, slug). Running an import twice must not create duplicates.
- **Ownership chain:** products link to brands, and brands link to companies and parent companies. Ownership is its own mapping, not a field on the product.
- **AI scores:**
  - Every score must cite its sources and include a confidence value.
  - Record the model and rubric version with each score.
  - New scores go into a review queue in the admin portal. Only reviewed scores (or ones passing the rule set in the plan) are shown to users.
- **Scrapers:**
  - Respect robots.txt and rate limits: at most about 1 request per second per host, with backoff on errors. Cache aggressively.
  - Record each source's access method and terms in `docs/catalog/SOURCES.md`.
  - Ask me before using a source whose terms prohibit automated access.
- **Validation before writing:** check required fields, price sanity, unit and size normalization, and duplicates.

## Don'ts

- Don't edit the legacy folder.
- Don't give any tool write access to production data.
- Don't add paid services, or new dependencies without a reason in `DECISIONS.md`.
- Don't mark a task done without running its verification.
