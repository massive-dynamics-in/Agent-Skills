# Project conventions (edit or delete this file)

These override the rest of the `react` skill. They apply to Vite and Next.js projects alike.

## Tailwind + shadcn/ui, scaffolded by CLI

- UI is Tailwind CSS with shadcn/ui. Do not mix in another UI library.
- Create projects and add components with the CLI, never by hand:
  ```bash
  npx shadcn@latest init -t vite -b base -p nova --no-monorepo -n my-app     # or -t next
  npx shadcn@latest add button card dialog
  npx shadcn@latest search -q "table"
  npx shadcn@latest docs button
  npx shadcn@latest info
  ```
- Pass all of `-b`, `-p` and `--no-monorepo`. Otherwise `init` stops at a question, and without a terminal it exits successfully having created nothing. Use `-b radix` for a project already on Radix.
- `init` creates its own git repository, with an initial commit when git has a name and email configured. Inside an existing repository, or when no commit was asked for, check that `git -C my-app rev-list --all --count` prints 0 or 1, then delete `my-app/.git`.
- Dependencies are installed by command, not by editing `package.json`.
- `components/ui/` is CLI output. Change it only deliberately, or wrap it.
- Do not add `baseUrl` to tsconfig; `paths` is enough and newer TypeScript rejects `baseUrl`.
- Use theme tokens (`bg-background`, `text-muted-foreground`), not hard-coded colors. Merge classes with `cn()`.
- Design every screen for desktop, tablet and mobile (`references/best-practices.md`, "Responsive layout").

## Vite: after scaffolding

```bash
cd my-app
npm pkg set scripts.typecheck="tsc -b"   # the template's `tsc --noEmit` checks no files
npx shadcn@latest add sonner             # if the app shows toasts
npm uninstall next-themes
npm install -D eslint-config-prettier    # for the commit hook and lint config
```

Then follow the `react-vite` skill's setup from its `npm install react-router` line onward.

- Keep the generated `vite.config.ts`, which loads Tailwind and the `@/` alias. Add the dev proxy to it.
- The template lints with **ESLint**, not Oxlint. Use the ESLint form of the commit hook and import boundaries (`react-vite`) and of the hardcoded string rule (`references/i18n.md`).
- `components/ui/sonner.tsx` reads the theme from `next-themes`. Change that import to `import { useTheme } from "@/components/theme-provider"`.
- Keep `ThemeProvider` around the app (`conventions-examples.md`). It toggles the theme when `d` is pressed; remove that effect unless wanted.
- Some components ship English text, such as "Close" in `dialog` and `sheet`, or "Previous" and "Next" in `pagination`. Translate it when you add them. The hardcoded string rule reports most of it, but not default values such as `text = "Previous"`.

## File names

All source files are kebab-case, as the shadcn CLI generates them: `order-list.tsx`, `use-orders.ts`, `home-page.tsx`. Exported names stay `OrderList` and `useOrders`. Framework names such as `page.tsx` are unchanged. Rename the files the examples in `references/` call otherwise.

## Reuse first

1. existing project components, 2. installed shadcn components, 3. official `@shadcn` registry components and blocks, 4. only then build a new one.

## Services

```
src/
├── services/              all API calls and the shapes they return
│   ├── http.ts            the one shared client
│   ├── session.ts         sign-in tokens, when the app has sign-in
│   ├── order.service.ts   requests for one resource
│   └── order.schema.ts    its response schemas and types
├── features/orders/       components/  hooks/  schema.ts (forms)
├── components/  hooks/  lib/  stores/  i18n/
└── pages/ or app/
```

Code for this layout is in `conventions-examples.md`. Use it instead of the matching examples in `references/`.

- Dependencies point one way: features -> services -> `lib/`. A service never imports from a feature.
- All API calls live in `src/services/<resource>.service.ts`, using one shared axios client (`src/services/http.ts`). Components use hooks, hooks use services. No `api.ts` inside features.
- Base URL comes from env (`VITE_API_URL` or `NEXT_PUBLIC_API_URL`).
- Do not invent endpoints or response shapes. Ask for the running backend URL and API docs, check real responses, then build. If it is unreachable, say so.

## List screens

Include whatever the API supports: debounced search, sorting, pagination, filters, and loading, empty and error states. Keep these in URL params. Build the pieces once (`DataTable`, `SearchInput`, `TablePagination`, `useListParams`).

## Translation key style

- Vite uses `react-i18next`, Next.js uses `next-intl`.
- One flat JSON file per language: `src/i18n/locales/<lang>.json`. No per-screen files or key prefixes. Keys are snake_case and describe the text.
- Only shared lists are grouped, one level, in UPPERCASE: `"STATUS": { "active": "Active" }`.

## Consistency

New screens match existing ones: layout, `PageHeader`, form behaviour, confirmations for destructive actions, toasts, naming and theme.

## Ask when it changes the result

Project type, framework, brand, languages, or backend details: ask in one short batch. Otherwise choose the industry standard and state the assumption.
