# Agent Skills Starter

Ready-made agent skills for full-stack projects. Clone, keep the skills your stack needs, delete the rest, and start building.

Each skill covers folder structure, coding style, best practices and testing for one technology.

New projects built with them lint and format staged files before every commit: husky for JavaScript and TypeScript, pre-commit for Python, a git hook for Flutter.

## Skills

| Area | Skills |
|---|---|
| Language | `typescript`, `python` |
| Frontend | `react`, `react-vite`, `react-nextjs` |
| Mobile (Android and iOS) | `flutter` |
| Backend | `nodejs`, `nodejs-express`, `nodejs-nestjs`, `python-fastapi` |
| Database | `mongodb`, `postgresql` |
| Shared | `api-design`, `security`, `testing`, `devops`, `git-workflow` |

## Quick start

```bash
git clone <this-repo-url> my-project
cd my-project
rm -rf .git && git init

node scripts/setup.mjs --list
node scripts/setup.mjs --keep react-nextjs,nodejs-express,postgresql,security,testing,git-workflow
```

`--keep` also keeps what a skill builds on (`nodejs-express` brings `nodejs` and `typescript`). It shows what it will delete and asks first; add `--dry-run` to preview. Deleting folders in `.agents/skills/` by hand works too.

Then edit `AGENTS.md` to describe your project, replace this README and `LICENSE` with your own, delete `.github/workflows/skills.yml` (it checks this repository's skills), and ask your agent to build.

Common picks:

| Stack | `--keep` |
|---|---|
| MERN | `react-vite,nodejs-express,mongodb` |
| Next.js + Postgres | `react-nextjs,postgresql` |
| NestJS API | `nodejs-nestjs,postgresql,api-design` |
| Python API + React | `react-vite,python-fastapi,mongodb` |
| Flutter app + Node API | `flutter,nodejs-express,mongodb` |

Add `security,testing,devops,git-workflow` to any of them.

## Supported tools

Skills use the open `SKILL.md` format, so they are not tied to a model. There is one copy of each, ready after cloning:

```
.agents/skills/      the skills
.claude/skills       link to ../.agents/skills
```

| Tool | Reads |
|---|---|
| OpenAI Codex, GitHub Copilot, Cursor and other tools that use the common folder | `.agents/skills/` |
| Claude Code | `.claude/skills` (the link) |

`AGENTS.md` also points to the skills, for tools that do not load them by themselves. If you do not use Claude Code, you can delete `.claude/`. Tool support changes often, so check your tool's documentation.

**Windows:** Git needs symlink support for the link (turn on Developer Mode, then clone with `git clone -c core.symlinks=true <url>`). If `.claude/skills` arrives as a small text file, repair it:

```bash
node scripts/setup.mjs --link
```

That creates a junction. Check `git status` before committing afterwards, so the skills are not added a second time under `.claude/`.

## Make them yours

Some skills have a `conventions.md` with opinionated choices: `react`, `flutter`, `nodejs-express`, `nodejs-nestjs`, `python-fastapi`, `mongodb`, `postgresql`. Examples: a `route → controller → method → model` layering, soft delete with `mongoose-delete`, shadcn/ui added by CLI, internationalization from day one, and the agent never starting a database itself.

Keep it, edit it, or delete it. Without it the skill falls back to common community practice.

Where the conventions change the folder layout (`react`, `nodejs-express`, `nodejs-nestjs`, `python-fastapi`), a `conventions-examples.md` shows the code in that layout. Delete it together with `conventions.md`.

## Contributing a skill

```
.agents/skills/<name>/
├── SKILL.md          # frontmatter (name, description), core rules, reference table
├── conventions.md    # optional opinionated overrides
├── conventions-examples.md  # code for a layout the conventions change
└── references/       # detail, loaded only when needed
```

- The `description` decides when a skill is used, so say what it covers and when to use it, on one line, without `": "`.
- Keep `SKILL.md` short and put detail in `references/`.
- A skill that builds on another is named `<base>-<name>`, such as `python-fastapi`. Keep folders flat: nested skills are not loaded.
- A skill must still make sense when unrelated skills are deleted.
- If it builds on another skill, add it to `REQUIRES` in `scripts/setup.mjs`.
- Run `node scripts/validate.mjs`. It also rejects a code example whose path is outside the skill's layout, listed in that script.
- After changing commands or code examples, run `node scripts/check-examples.mjs <target>`. It builds a project from the skill's own instructions and runs its checks. Targets are `express`, `nestjs`, `vite`, `nextjs`, `fastapi`, `postgresql`, `mongodb` and `flutter`, plus `express-conventions`, `vite-conventions` and `fastapi-conventions` for what the conventions switch to. It needs network access and the tools for that stack, builds Docker images when Docker is running, and never connects to a database.

Version-specific advice was checked in December 2026. Libraries move quickly, and the project's installed versions always win.

## License

MIT. See `LICENSE`.
