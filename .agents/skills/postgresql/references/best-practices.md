# PostgreSQL best practices

## Naming

`snake_case`, plural table names, `id` primary keys, `<singular>_id` foreign keys, `created_at`/`updated_at`, index names `<table>_<columns>_idx`.

## Data types

| Need | Use | Avoid |
|---|---|---|
| text | `text` (+ `CHECK` for length) | `char(n)` |
| time | `timestamptz` | `timestamp` without zone |
| money | `bigint` minor units or `numeric` | `float`, `real`, `money` |
| ids | `uuid` or `bigint generated always as identity` | `serial` |
| fixed set | `CHECK` or lookup table (enums are hard to change) | free text |
| flexible attributes | `jsonb` | `json`; `jsonb` for data you join or constrain |

## Design

- Normalize first; denormalize only for a measured read problem.
- Choose `ON DELETE` deliberately: `restrict` by default, `cascade` only for true ownership.
- Soft delete (`deleted_at`) needs partial unique indexes: `CREATE UNIQUE INDEX ... WHERE deleted_at IS NULL;`
- Multi-tenant: `tenant_id` on every tenant table, leading in indexes; consider row-level security.

## Indexes

- B-tree for equality, range and sort; GIN for `jsonb`, arrays and full-text; partial for common filtered subsets.
- Composite order: equality columns first, then sort or range.
- Postgres does not index foreign keys automatically.
- Unused indexes cost writes; check `pg_stat_user_indexes`.

## Queries

- Select only needed columns; paginate every list.
- Keyset pagination for large sets: `WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 20`.
- Avoid N+1: join or `= ANY($1)`.
- Upsert with `INSERT ... ON CONFLICT`, not check then insert.
- Investigate with `EXPLAIN (ANALYZE, BUFFERS)` (it executes the statement, so wrap writes in a rolled-back transaction). `pg_stat_statements` finds the expensive queries.

## Transactions

- Group writes that must succeed together; keep them short, with no external calls inside.
- Prevent lost updates with atomic `UPDATE ... SET n = n + 1`, `SELECT ... FOR UPDATE`, or a version column.
- `SERIALIZABLE` requires retrying on error `40001`.
- Lock rows in a consistent order to avoid deadlocks.

```ts
await db.transaction(async (tx) => {
  // use tx, not db, for every statement
});
```

## Error codes

`23505` unique violation (409), `23503` foreign key violation (409 or 422), `23514` check violation (422), `40001`/`40P01` retry.

## Operations

A least-privilege role per service, TLS, a connection pool sized to the server (PgBouncer for many instances or serverless), `statement_timeout`, and backups with tested restores.
