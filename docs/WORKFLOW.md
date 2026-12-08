# Working protocol

- Do not ask the user questions unless truly blocked. Choose a default and write it in `docs/DECISIONS.md`.
- Work on ONE task at a time, in order. If a task will clearly take longer than about 15 to 20 minutes, split it in `docs/TASKS.md` first.
- AFTER EVERY TASK, before starting the next:
  1. run typecheck, lint, tests and build for what exists and fix failures;
  2. make sure the dev server still starts;
  3. git commit with a message like `T7: purchase entry creates batches`;
  4. tick the task in `docs/TASKS.md`;
  5. update `PROGRESS.md`;
  6. print a 4-line status: task finished, what to try in the browser, what is next, any problem.
- `PROGRESS.md` format: Last updated (date/time); Current task; Done (task ids); Next (next 3 tasks); How to run (exact commands); What I can test right now (click-by-click); Known issues.
- If the user types `WRAP UP`: finish or safely park the current task, run the checks, commit (start the message with WIP if unfinished and say exactly where it stopped in `PROGRESS.md`), update `PROGRESS.md`, then stop.
- Never leave the repo broken at a commit. Never delete the user's files or rewrite finished work without a written reason. Never run `wrangler deploy` or anything needing the user's Cloudflare login; deployment is the user's step later.
- Keep every script cross-platform (Windows, macOS, Linux): Node scripts, not bash-only commands. Assume Windows.
- Never claim a test passed unless it was run. Summarise the real command output.
- Prefer the simplest thing that satisfies the spec. If time runs short, cut from the BOTTOM of the task list, never from the safety-critical core (stock atomicity, expiry blocking, auth).
