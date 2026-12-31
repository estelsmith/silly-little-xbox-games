---
name: commit-and-push
description: >-
  ALWAYS activate immediately when the user says "commit and push" (case-insensitive, including
  variations like "commit and push changes" or "commit & push") or asks to commit pending changes,
  push, and watch GitHub Actions deployment. Stages and commits pending changes, pushes to the
  remote branch, and watches the Deploy to GitHub Pages (.github/workflows/deploy.yml) workflow
  until deployment succeeds or fails.
---

# Commit, Push, and Watch Deployment

**Primary Trigger Phrase:** `"commit and push"` (case-insensitive).

This skill stages and commits pending changes, pushes to GitHub, and watches the
`Deploy to GitHub Pages` (`.github/workflows/deploy.yml`) workflow until the deployment finishes.

## Live Checklist

Track these 4 steps with your checklist tool as you execute (Antigravity: `update_steps`; Claude Code:
`TaskCreate`/`TaskUpdate` or `TodoWrite`; skip the checklist if you have none):

1. `Inspect pending changes`
2. `Commit pending changes`
3. `Push to remote`
4. `Watch GitHub Pages deploy`

## Procedure

### 1. Inspect Pending Changes and Branch State

Run a quick status check before touching git state:

```bash
git branch --show-current && git status -sb && git diff --stat && git diff --cached --stat
```

- **Branch check**: `.github/workflows/deploy.yml` only triggers on pushes to `main`. If on another
  branch, tell the user that pushing will not trigger GitHub Pages deployment and confirm how they
  want to proceed before pushing.
- **Safety check**: Scan untracked and modified paths for anything accidental or sensitive (e.g.,
  `.env*`, credentials, temporary scratch files, stray debug dumps). If anything looks unintended,
  stop and ask the user before staging it.

### 2. Stage and Commit Pending Changes

- **When pending changes exist** (modified, deleted, untracked, or staged files):
  1. Stage the intended changes (`git add -A` when all pending changes belong to the current work;
     otherwise stage explicit paths).
  2. Inspect `git diff --cached --stat` (and specific diffs as needed) so the commit message
     accurately reflects everything being committed.
  3. Write a concise, imperative, sentence-case commit subject matching the repo's history (e.g.,
     `Add Schedule One 3D game`, `Fix Paint the Bar Red camera lean`, ≤ 72 chars). Add a short body
     only when multiple distinct changes warrant context.
  4. Commit:
     ```bash
     git commit -m "<subject>"
     ```
- **When the working tree is clean**:
  - If `HEAD` is ahead of `origin/<branch>`, mark step 2 `skipped` (or note existing unpushed
    commits) and proceed directly to Step 3.
  - If `HEAD` is already up to date with `origin/<branch>`, tell the user there are no pending
    changes or unpushed commits, then still run Step 4 against `HEAD` to confirm the latest deploy
    status.

### 3. Push to Remote

```bash
git push
```

- If the branch has no upstream yet, use `git push -u origin "$(git branch --show-current)"`.
- **Never force-push `main`.** If `git push` is rejected due to remote commits, stop, report the
  divergence, and ask the user before rebasing or merging.
- Capture the pushed commit SHA: `git rev-parse HEAD`.

### 4. Watch GitHub Actions Deployment

Run the bundled watcher script [watch-deploy.sh](./scripts/watch-deploy.sh) against the pushed
commit SHA:

```bash
bash .agents/skills/commit-and-push/scripts/watch-deploy.sh "$(git rev-parse HEAD)"
```

- **Antigravity:** Call `run_command` with `WaitMsBeforeAsync: 5000` and
  `NotificationTimeoutSeconds: 600`.
- **Claude Code:** Call `Bash` with `run_in_background: true`. You are re-invoked when it exits, so
  end your turn with a one-line status and write the Step 5 report then. In T3 Code, first call
  `t3_background_wait` with the task ID so the thread stays marked as working.
- Let the command run in the background and wait reactively for completion—do **not** poll in a loop
  or schedule manual timers.
- The script automatically:
  1. Resolves `gh` (including `mise` fallbacks) and verifies authentication.
  2. Waits up to 90s for the `deploy.yml` run matching the exact commit SHA to register.
  3. Watches the run until both `verify` (`checks` and `tests`) and `deploy` jobs complete
     (`--exit-status --compact`).
  4. Prints the Actions run URL and live GitHub Pages URL on success, or the failing job summary and
     tail of `--log-failed` on failure.

### 5. Report the Result

- **On success**: Report concisely:
  - Commit SHA and message (or pushed commit count/range if multiple unpushed commits were pushed)
  - Branch pushed
  - Confirmation that `Deploy to GitHub Pages` (`verify` — `checks` & `tests` — and `deploy`)
    succeeded, with the Actions run URL and live GitHub Pages URL
- **On failure**: Report the Actions run URL, which job/step failed, and the root cause from the
  failed logs, then offer to fix it.
