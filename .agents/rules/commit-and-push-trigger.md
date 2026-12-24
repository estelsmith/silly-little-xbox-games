---
trigger: always_on
description: Trigger the commit-and-push skill when the user says "commit and push".
---

# Commit and Push Trigger

Whenever the user says **"commit and push"** (case-insensitive, including slight variations like
`"commit and push changes"` or `"commit & push"`), **immediately read and follow**
`.agents/skills/commit-and-push/SKILL.md`:

- Inspect pending changes and branch status, stage and commit pending work with a concise imperative
  commit message (or push existing unpushed commits if the tree is clean), push to the remote, and
  watch the `Deploy to GitHub Pages` (`.github/workflows/deploy.yml`) GitHub Actions workflow until
  deployment finishes.
- Only skip watching deployment if the user explicitly asks not to watch it, or if pushing to a
  non-`main` branch that does not trigger `deploy.yml` (in which case warn the user first).
