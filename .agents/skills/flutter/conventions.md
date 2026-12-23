# Project conventions (edit or delete this file)

These override the rest of the `flutter` skill.

## Scaffold with the CLI

Create projects and add packages by command (`flutter create`, `flutter pub add`), not by editing files by hand.

## Reuse first

Search existing widgets, then the Material, Cupertino and already-installed packages, before writing a new one. Build shared pieces once (`PageHeader`, `EmptyState`, list and search widgets). One widget per file.

## API calls

- Only repository classes talk to the backend, through one shared client.
- Do not invent endpoints or response shapes. Ask for the running backend URL and API docs, check real responses, then build. If it is unreachable, say so.
- Never start, install or provision a database or backend service yourself.

## List screens

Include whatever the API supports: debounced search, sorting, pagination or infinite scroll, filters, pull to refresh, and loading, empty and error states.

## Translation key style

- One ARB file per language. No per-screen key prefixes: keys are camelCase and describe the text, and common words are shared.

## Consistency

New screens match existing ones: layout, form behaviour, confirmation for destructive actions, feedback messages, theme and naming.

## Ask when it changes the result

Organization id, target platforms, languages, brand or backend details: ask in one short batch. Otherwise choose the industry standard and state the assumption.
