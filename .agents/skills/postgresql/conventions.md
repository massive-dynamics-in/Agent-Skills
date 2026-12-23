# Project conventions (edit or delete this file)

These override the rest of the `postgresql` skill.

## Database is provided by the user

- Never create, install, start or provision PostgreSQL: no `docker run postgres`, compose service, testcontainers, cloud provisioning or service manager commands.
- Before writing or running anything that connects, check for `DATABASE_URL` in `.env`. If there is none, ask for it.
- If a connection fails, report it and ask the user to fix their service.
- Tests use the user's server with a separate `_test` database.
- Only placeholders in `.env.example`.

## Data safety

- Business records are soft-deleted (`deleted_at`), never hard-deleted.
- Ask before running migrations against any shared database.

## Soft delete

Add `deletedAt` to business tables, make unique indexes partial, and filter deleted rows in every read and join.

```ts
// src/db/soft-delete.ts
import { isNull, sql } from "drizzle-orm";
import { pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(), // no .unique(): a deleted email must be reusable
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("customers_email_idx").on(t.email).where(sql`${t.deletedAt} is null`)],
);

export const notDeleted = isNull(customers.deletedAt);
// read:   db.select().from(customers).where(and(eq(customers.id, id), notDeleted))
// delete: db.update(customers).set({ deletedAt: new Date() }).where(eq(customers.id, id))
```
