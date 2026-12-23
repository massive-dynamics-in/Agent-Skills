# Project instructions

## About this project

<!-- Replace with what you are building, the chosen stack and the run commands. -->

## Skills

Standards for this project live in `.agents/skills/<name>/SKILL.md`. (`.claude/skills` is a link to that folder.)

If your tool does not load skills by itself, read the `description` at the top of each `SKILL.md` and open the ones that match your task.

- Before working in an area, read the matching skill and only the references the task needs.
- A skill's `conventions.md`, when present, overrides the rest of that skill.
- Order of precedence: the user's instruction, then the existing code, then `conventions.md`, then the skill.

## Always

- Verify your work (type check, lint, tests, build) and report real results.
- Ask before destructive actions, deployments or pushes.
- Never commit secrets.
