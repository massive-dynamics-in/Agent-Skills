---
name: testing
description: Testing strategy and end-to-end testing - what to test at which level, writing test cases, test data, coverage, flaky tests and Playwright. Use when planning tests, writing test cases, adding E2E tests, raising coverage or fixing flaky tests.
---

# Testing

Strategy across the stack. Each technology skill has its own unit and integration examples.

## Rules

- Test behaviour through public interfaces.
- Most tests are fast unit and integration tests; a few E2E tests cover critical journeys.
- Every bug fix comes with a test that failed before it.
- Tests are deterministic and independent.
- Never weaken, skip or delete a failing test just to get green. Report it.
- Report what you ran and the real result.
- Add packages by command (`npm install x`, `pnpm add x` or `yarn add x`, matching the lockfile), never by typing them into `package.json` and running a bare install.

## References

| Task | Read |
|---|---|
| Choosing levels, writing test cases, coverage, flakiness | `references/strategy.md` |
| Browser end-to-end tests | `references/playwright.md` |
