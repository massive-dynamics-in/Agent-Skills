# Project instructions

## About this project

<!-- Replace with what you are building, the chosen stack and the run commands. -->

## Repository layout

- One app: it lives at the repository root.
- Several apps: one folder each, such as `frontend/`, `backend/` and `mobile/`. Each has its own dependency file, config and tests, and no app imports another's source.
- The root holds only what spans them, such as this file, the README, `.gitignore`, CI workflows and commit hooks.
- The skills' paths are relative to an app's folder, not to the repository root.

## Code organization

- Before creating a file, read the layout of the skill that covers it, and put the file where that layout says.
- One layout per app. Do not add a second folder for a job an existing folder already does.
- When a project already has a different layout, follow the project.

## Dependencies and components

- Add every package and UI component with its tool's command: `npm install x`, `pnpm add x`, `yarn add x`, `uv add x`, `pip install x` or `pip3 install x`, `flutter pub add x`, `npx shadcn@latest add button`.
- Never type a dependency or a version into `package.json`, `pyproject.toml`, `requirements.txt` or `pubspec.yaml`, and never hand-write a component the CLI can add.
- A bare `npm install`, `npm ci`, `uv sync` or `flutter pub get` only installs what is already recorded, as after a clone or in CI. It is not how a package gets added.
- Use the package manager of the project's lockfile. With pip, record what was installed by command (`pip freeze > requirements.txt`).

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
