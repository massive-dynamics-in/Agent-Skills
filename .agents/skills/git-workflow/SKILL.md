---
name: git-workflow
description: Git branching, commit messages, pull requests and code review standards. Use when committing, creating a branch, writing a commit message or PR description, reviewing a diff or pull request, resolving conflicts or preparing a release.
---

# Git workflow and code review

Follow the repository's existing conventions first (`git log`, PR template, contributing guide).

## Rules

- Commit or push only when asked.
- Branch from the default branch; do not commit directly to it.
- Small, focused commits and pull requests.
- Let commit hooks run. Do not use `--no-verify` unless asked; fix what the hook reports.
- Read `git status` and the diff before committing; never commit secrets, `.env` or build output.
- Ask before anything that rewrites shared history or discards work (`push --force`, `reset --hard`, `clean`, deleting branches).

## References

| Task | Read |
|---|---|
| Branches, commits, pull requests, releases | `references/commits-and-prs.md` |
| Reviewing code | `references/code-review.md` |
