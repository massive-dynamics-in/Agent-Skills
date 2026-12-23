# Project conventions (edit or delete this file)

These override the rest of the `react` skill. They apply to Vite and Next.js projects alike.

## Tailwind + shadcn/ui, scaffolded by CLI

- UI is Tailwind CSS with shadcn/ui. Do not mix in another UI library.
- Create projects and add components with the CLI, never by hand:
  ```bash
  npx shadcn@latest init -t vite -n my-app     # or -t next
  npx shadcn@latest add button card dialog
  npx shadcn@latest search -q "table"
  npx shadcn@latest docs button
  npx shadcn@latest info
  ```
- Dependencies are installed by command, not by editing `package.json`.
- `components/ui/` is CLI output. Change it only deliberately, or wrap it.
- Do not add `baseUrl` to tsconfig; `paths` is enough and newer TypeScript rejects `baseUrl`.
- Use theme tokens (`bg-background`, `text-muted-foreground`), not hard-coded colors. Merge classes with `cn()`. Mobile first.

## Reuse first

1. existing project components, 2. installed shadcn components, 3. official `@shadcn` registry components and blocks, 4. only then build a new one.

## Services

- All API calls live in `src/services/<resource>.service.ts`, using one shared client (`src/services/http.ts`). Components use hooks, hooks use services.
- Base URL comes from env (`VITE_API_URL` or `NEXT_PUBLIC_API_URL`).
- Do not invent endpoints or response shapes. Ask for the running backend URL and API docs, check real responses, then build. If it is unreachable, say so.

## List screens

Include whatever the API supports: debounced search, sorting, pagination, filters, and loading, empty and error states. Keep these in URL params. Build the pieces once (`DataTable`, `SearchInput`, `TablePagination`, `useListParams`).

## Internationalization (always on)

```bash
npm install i18next react-i18next i18next-browser-languagedetector
```

- Every user-facing string goes through `t()`, including labels, placeholders, `aria-label`s, toasts and validation messages.
- One flat JSON file per language: `src/i18n/locales/<lang>.json`. No per-screen files or key prefixes. Keys are snake_case and describe the text.
- Only shared lists are grouped, one level, in UPPERCASE: `"STATUS": { "active": "Active" }`.
- Update every language file in the same change. Format dates and numbers with `Intl`.

## Consistency

New screens match existing ones: layout, `PageHeader`, form behaviour, confirmations for destructive actions, toasts, naming and theme.

## Ask when it changes the result

Project type, framework, brand, languages, or backend details: ask in one short batch. Otherwise choose the industry standard and state the assumption.
