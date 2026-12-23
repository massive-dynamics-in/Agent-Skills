# Migrations

| Tool | Create | Apply |
|---|---|---|
| Drizzle | `npx drizzle-kit generate --name add_status` | `npx drizzle-kit migrate` |
| Alembic | `alembic revision --autogenerate -m "add status"` | `alembic upgrade head` |

`drizzle-kit push` edits the database without a migration file. Use it only on a disposable local database.

## Always

- Read the generated SQL before applying. Autogenerate can turn a rename into drop plus add, which loses data.
- Commit migrations with the code. Never edit one that has been applied elsewhere.
- Apply in the deploy pipeline, once, before the new version takes traffic.
- Set `lock_timeout` so a blocked migration fails instead of stalling the application.

## Zero-downtime recipes

| Change | Safe approach |
|---|---|
| Add column | add as nullable or with a constant default |
| Add `NOT NULL` | add `CHECK (col IS NOT NULL) NOT VALID`, `VALIDATE CONSTRAINT`, then `SET NOT NULL` |
| Add index | `CREATE INDEX CONCURRENTLY` (outside a transaction) |
| Add foreign key | `ADD CONSTRAINT ... NOT VALID`, then `VALIDATE CONSTRAINT` |
| Rename or retype | expand and contract: new column, dual write, backfill, switch, drop later |
| Drop column | stop using it in code first, drop in a later release |

Backfill in batches by primary key, committing between batches.

### Running these with a migration tool

`CREATE INDEX CONCURRENTLY` fails inside a transaction, and both tools use one.

- **Drizzle:** `drizzle-kit migrate` applies all pending migrations in one transaction. Build the index first as its own deploy step (`psql "$DATABASE_URL" -c 'CREATE INDEX CONCURRENTLY IF NOT EXISTS ...'`), and write `CREATE INDEX IF NOT EXISTS` in the migration so it does nothing there but still creates the index on a new database.
- **Alembic:** wrap it in `with op.get_context().autocommit_block():` and pass `postgresql_concurrently=True` to `op.create_index`.

For the same reason, release a `NOT VALID` constraint and its `VALIDATE` in separate deploys. In one transaction the first lock is held while the table is validated.

## Destructive changes

State what will be lost, confirm a backup exists, and get explicit approval before running them against shared data.
