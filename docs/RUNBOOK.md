# Runbook

What to do when the scheduled pipeline stops, fails, or the free tier fills. Written for the owner. Commands are in `docs/COMMANDS.md`; the reasons are in `docs/DECISIONS.md` (D-154 backups, D-155 schedules and budget, D-161 budget alarms, D-162 stale schedules).

How you find out: a GitHub issue (labels `pipeline-failure`, `budget-alarm`), a red banner on the admin Quality page, mail from GitHub or Supabase. The next Claude session reads the open issues first.

## A job stopped running (issue "Stale: <job>")

1. Actions tab: find the workflow (`Pipeline OFF` or `Pipeline sources`). Is it **disabled**? Was the job skipped, or did it fail (a `pipeline-failure` issue will say)?
2. Disabled: see "Workflows were disabled" below.
3. Failed: see "A run failed".
4. Neither: the cron may have been edited. Check `.github/workflows/*.yml` against the "Refresh intervals" table in `docs/PLAN_ARCHIVE.md` (Phase 6) and `STALE_ROWS` in `pipeline/src/budget/stale.ts`.
5. Dispatch the job by hand (`gh workflow run pipeline-off.yml -f task=<task>`, or `pipeline-sources.yml -f source=<source>`). The issue closes by hand once the next scheduled run completes; the stale check opens a new one if it is still late.

## Workflows were disabled

GitHub disables scheduled workflows in a public repository after 60 days with no repository activity, and mails the repository owner (the docs don't promise the mail; the Quality banner is the backup).

1. Actions tab, click the workflow, **Enable workflow**; or `gh workflow enable pipeline-off.yml` and `gh workflow enable pipeline-sources.yml`.
2. Dispatch each once: `gh workflow run pipeline-off.yml`, and each source in `pipeline-sources.yml`.
3. Push any commit. Activity is what keeps them on; the weekly `keep-enabled` job can't start a workflow that is already disabled.
4. Check that the Quality banner turns back to a line ("Newest scheduled run finished ...").

## The project paused (Supabase)

The free project pauses after about 7 days of low activity (the daily OFF run counts as activity; if it stops, this follows). Supabase mails the owner about a week before.

1. supabase.com dashboard, the project, **Resume project** (a paused project can be restored for up to a year).
2. Wait until it is healthy, then dispatch `Pipeline OFF` once (`gh workflow run pipeline-off.yml`).
3. If a run failed meanwhile, see "A run failed".
4. Past the restore window, or if the data is gone: "Restore from a backup".

## A run failed (issue "<job> failed")

1. Open the run linked in the issue. The log has counts and ids, never keys.
2. Retry by dispatch if it looks like a network error (`fetch failed`, HTTP 5xx, 429).
3. Otherwise the next Claude session fixes it first (it reads open `pipeline-failure` issues before its own task). Leave the issue open.

## A budget alarm opened (issue "Budget alarm: <metric>")

The issue says the line and the action, from `docs/catalog/BUDGET.md` §6. Warning: plan the lever in §7. Critical (database 450 MB, Storage 800 MB, OpenRouter 95%): pause the optional imports first. Close the issue when dealt with; the next weekly check opens a new one if the line is still crossed.

## Restore from a backup

Weekly the `Pipeline OFF` backup job writes the `backups` bucket and the private repository `sarvis-backups` (the copy that outlives the project). To check a backup, or to load it into a **local** stack: `npm run pipeline -- restore backup [<dir>]` (see COMMANDS.md). Restoring into a new hosted project: create the project, apply `supabase/migrations`, load the backup files with the same command pointed at it (a task of its own; Phase 10's production plan covers the procedure).

## Monthly checklist (owner, 5 minutes)

- Supabase dashboard: **egress** this month against the 4 GB line (a job can't read it: it needs an account-wide token).
- Actions tab: every scheduled workflow enabled; last scheduled runs green.
- Mail from GitHub (workflow disabled, failed runs) and Supabase (pause warning) read, not filtered away.
- Open issues: `pipeline-failure` and `budget-alarm`, each answered or closed.
- Quality page: the schedule line under the title shows a recent run.
