---
description: Pick up the next task from docs/PLAN.md and complete it
---

Start a work session on Sarvis.

1. Read `docs/PROGRESS.md` (only the "Waiting on Luka" section, if there is one, and the top entry: read the first ~80 lines, not the whole file) and `docs/PLAN.md` ("How this file works" explains the format). Don't read `docs/PLAN_ARCHIVE.md` unless a task points you to a finished task's detail. Then check the last push: `gh issue list --label pipeline-failure --state open` and `gh run list --workflow e2e.yml --limit 1`. If `E2E` failed on the previous task's commit, fix that first (it is that task's unfinished verification) and say so in PROGRESS. If it is still running, carry on and look again before you push. (`Hosted DB checks` runs after the daily OFF run, not per push: a red run is an open issue.)
2. If the top PROGRESS entry says a task was left mid-way, resume that task. Otherwise take the first unticked task whose dependencies are all done and that has no ⏸ line. $ARGUMENTS
3. Tell me in two or three lines which task you're doing and how you'll verify it. Then start without waiting, unless the task needs a decision from me.
4. Do the task. Stay inside its scope. If you find extra work that's needed, add it to PLAN.md as a new task (format and placement as in "How this file works") instead of doing it now. If the task reaches a 🟡 step, ask me. If I can't answer now, put the question or the list to approve under `## Waiting on Luka` at the top of PROGRESS, add a ⏸ line to the task saying what's left, commit, and stop.
5. Run the task's verification as written in PLAN.md (screenshots, tests, sample runs), within the **verification budget** in "How this file works": locally, `typecheck`, `lint`, `test` and only the e2e specs the task touched or could break (`npm run e2e -- <spec files>`); the full e2e suite runs once, on GitHub, after the push. Run the full suite locally only for an exit check or when the task changes auth, navigation, the e2e setup or a shared component. If verification fails, fix it or record what's broken.
6. When verification passes:
   - Tick the task in `docs/PLAN.md` and archive it as "How this file works" describes: full text to `docs/PLAN_ARCHIVE.md`, one line under **Done**. If the task had a ⏸ line, remove the answered question from "Waiting on Luka" in PROGRESS.
   - Add an entry at the top of `docs/PROGRESS.md`: date, task ID, what changed, how it was verified, anything I need to know. Keep it to about 15 lines: results and numbers, not the story of how you got there. Detail that a later task needs goes in DECISIONS or the code.
   - Add an entry to `docs/DECISIONS.md` only for a choice a later session could get wrong without it (architecture, data rules, a rejected alternative). Routine implementation notes don't need one.
   - Update `docs/COMMANDS.md` if any command changed (and the short table in `CLAUDE.md` if the command is listed there).
   - Commit code and docs together, with a message that starts with the task ID. Don't add a follow-up commit just to record a CI result: the commit's status on GitHub is the record.
7. End with one line naming the next task.

If the session is getting long or you're running low on context, stop at a clean point and follow `/handoff` instead of starting new work.
