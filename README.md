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

## Install

The repository is public, so every option below works from its link. None needs an account, except the GitHub CLI, which asks you to sign in.

| You want | Use |
|---|---|
| a new project with all the files | [Start a project](#start-a-project) |
| skills in a project you already have | [`npx skills`](#add-to-an-existing-project) or [GitHub CLI](#add-to-an-existing-project) |
| the skills in every Claude Code session | [Claude Code plugin](#claude-code-plugin) |

You can also download the [ZIP](https://github.com/massive-dynamics-in/Agent-Skills/archive/refs/heads/main.zip).

### Start a project

```bash
git clone --depth 1 https://github.com/massive-dynamics-in/Agent-Skills.git my-project
cd my-project
rm -rf .git && git init

node scripts/setup.mjs --list
node scripts/setup.mjs --keep react-nextjs,nodejs-express,postgresql,security,testing,git-workflow
```

`--keep` also keeps what a skill builds on (`nodejs-express` brings `nodejs` and `typescript`). It shows what it will delete and asks first; add `--dry-run` to preview. Deleting folders in `.agents/skills/` by hand works too.

Then edit `AGENTS.md` to describe your project, replace this README and `LICENSE` with your own, delete `.github/workflows/skills.yml` (it checks this repository's skills) and `.claude-plugin/` (it publishes them), and ask your agent to build.

Common picks:

| Stack | `--keep` |
|---|---|
| MERN | `react-vite,nodejs-express,mongodb` |
| Next.js + Postgres | `react-nextjs,postgresql` |
| NestJS API | `nodejs-nestjs,postgresql,api-design` |
| Python API + React | `react-vite,python-fastapi,mongodb` |
| Flutter app + Node API | `flutter,nodejs-express,mongodb` |

Add `security,testing,devops,git-workflow` to any of them.

### Add to an existing project

With [`skills`](https://github.com/vercel-labs/skills) (needs Node.js). It asks which skills and which agents:

```bash
npx skills add massive-dynamics-in/Agent-Skills
npx skills add massive-dynamics-in/Agent-Skills --skill react-nextjs react typescript
npx skills add massive-dynamics-in/Agent-Skills --skill '*'    # all of them
```

Add `-g` to install for your user instead of one project.

With the [GitHub CLI](https://cli.github.com) (`gh skill` is in preview). The skills are in a hidden folder, so it needs a flag:

```bash
gh skill install massive-dynamics-in/Agent-Skills --allow-hidden-dirs
gh skill install massive-dynamics-in/Agent-Skills --allow-hidden-dirs --all --agent claude-code
```

Both copy skills only, not `AGENTS.md` or the setup script. A skill that builds on another does not bring it along, so pick those too: `react-vite` and `react-nextjs` need `react` and `typescript`, `nodejs-express` and `nodejs-nestjs` need `nodejs` and `typescript`, `python-fastapi` needs `python`.

### Claude Code plugin

Inside Claude Code:

```
/plugin marketplace add massive-dynamics-in/Agent-Skills
/plugin install agent-skills-starter@massive-dynamics
```

On Claude Code 2.1.275 or later, one line does both:

```
/plugin install agent-skills-starter --marketplace massive-dynamics-in/Agent-Skills
```

The plugin holds all 17 skills, named like `agent-skills-starter:react`.

Every way of installing brings each skill's optional `conventions.md`. See [Make them yours](#make-them-yours).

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
