# React project structure

```
src/
├── components/
│   ├── ui/              # design-system primitives
│   └── common/          # shared app components (PageHeader, EmptyState)
├── features/
│   └── orders/
│       ├── components/
│       ├── hooks/       # useOrders, useCreateOrder
│       ├── api.ts       # requests for this feature
│       └── schema.ts    # Zod schemas and types
├── pages/               # route-level screens (or the framework's route folder)
├── hooks/               # shared hooks
├── lib/                 # api client, utilities
├── stores/              # global client state
├── i18n/                # setup and locales/<lang>.json
├── test/                # test setup and mock server
└── types/
```

## Rules

- Pages compose and wire data; they hold little markup of their own.
- Dependencies point one way. `components/`, `hooks/`, `lib/` and `stores/` never import from `features/` or `pages/`.
- Inside a feature, components call hooks, hooks call `api.ts`, and types come from `schema.ts`.
- A feature does not import from another feature's internals. Move shared code up to `components/`, `hooks/` or `lib/`.
- Start code next to where it is used; promote it when a second consumer appears.
- Import with the `@/` alias rather than long relative paths.

## Naming

| Thing | Convention |
|---|---|
| Component and its file | `OrderCard.tsx` |
| Hook | `useOrders.ts` |
| Other files | `kebab-case.ts` |
| Event props / handlers | `onSelect` / `handleSelect` |
| Test | `OrderCard.test.tsx` beside the component |

Shadcn-style projects use kebab-case component files; match the existing project.
