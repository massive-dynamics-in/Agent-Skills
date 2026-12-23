# Commit hook (dart format + flutter analyze)

Before every commit, staged Dart files are formatted and the project is analyzed. Git's own hooks are enough, so no Node tooling is needed. New projects get this while scaffolding; in an existing project without a hook, suggest it and add it only when asked.

## Setup

```bash
git init          # if not already a repository
mkdir .githooks   # then add the script below
chmod +x .githooks/pre-commit
git config core.hooksPath .githooks
```

```sh
#!/bin/sh
# .githooks/pre-commit: format the staged Dart files, then analyze.
set -e

staged() {
  git diff --cached --name-only --diff-filter=ACMR -z -- '*.dart' ':(exclude)*.g.dart'
}

[ -n "$(staged | tr -d '\0')" ] || exit 0

# Formatting a partly staged file would also commit its unstaged changes.
if ! staged | xargs -0 git diff --quiet --; then
  echo "pre-commit: stage or stash every change in the Dart files you are committing." >&2
  exit 1
fi

staged | xargs -0 dart format
staged | xargs -0 git add --
flutter analyze
```

The `#!/bin/sh` line must be first in the file. Commit `.githooks/`; each clone runs `git config core.hooksPath .githooks` once, so say so in the project's README.

`flutter analyze` stops the commit on warnings and infos too.

## Repository that already uses husky

Git has one hook path, so do not change it. Add a config in the Flutter folder for lint-staged, and leave `flutter analyze` to CI:

```json
{ "*.dart": "dart format" }
```

## Rules

- Keep `flutter test` in CI, not in the hook.
- Never skip the hook with `--no-verify`; fix what it reports.
