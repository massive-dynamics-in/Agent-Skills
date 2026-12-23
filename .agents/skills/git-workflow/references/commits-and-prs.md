# Branches, commits, pull requests

## Branches

`feat/order-export`, `fix/login-redirect`, `chore/update-deps`. Short lived; rebase or merge from main often.

## Commits (Conventional Commits)

```
type(scope): summary in the imperative, under 72 characters

Why the change was needed and anything non-obvious.

BREAKING CHANGE: what callers must do
```

Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. One logical change per commit, and each commit builds.

## Pull requests

```markdown
## What
One or two sentences.

## Why
The problem or ticket.

## How to verify
Commands or steps, and what you ran.

## Risk
Migrations, breaking changes, new env vars, rollback.
```

Aim for under about 400 changed lines. Include screenshots for UI changes. Self-review the diff first.

## Conflicts

Understand both sides before resolving; regenerate lockfiles with the package manager rather than hand-merging; run tests afterwards.

## Releases

Semantic versioning, annotated tags, a changelog written for users.
