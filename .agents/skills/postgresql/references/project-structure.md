# Layout and setup

A framework skill decides the folders. Use the layout below only when none applies, and never create both `repositories/` and `methods/`.

| With | Connection | Tables | Queries |
|---|---|---|---|
| this skill alone | `src/db/client.ts` | `src/db/schema.ts` | `src/repositories/` |
| `nodejs-express` conventions | `src/config/db.ts` | `src/models/` | `src/models/`, called by `src/methods/` |
| `nodejs-nestjs` conventions | a database module | `<domain>/<name>.model.ts` | `<domain>/<name>.methods.ts` |
| `python-fastapi`, domain layout | `app/core/database.py` | `app/<domain>/models.py` | `app/<domain>/service.py` |
| `python-fastapi` conventions | `app/utils/db.py` | `app/models/` | `app/methods/` |

```
src/
├── db/client.ts       # pool and ORM instance
├── db/schema.ts       # or db/schema/ with one file per domain
└── repositories/
drizzle/               # generated SQL migrations (committed)
drizzle.config.ts
```

## Drizzle

The API below is for `drizzle-orm` 0.4x. Version 1.0 changes the relational query API; check the installed version.

```bash
npm install drizzle-orm pg
npm install -D drizzle-kit @types/pg
```

```ts
// src/db/schema.ts
import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  ...timestamps,
});

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    totalMinor: integer("total_minor").notNull(),
    ...timestamps,
  },
  (t) => [
    index("orders_user_id_created_at_idx").on(t.userId, t.createdAt.desc()),
    check("orders_total_minor_check", sql`${t.totalMinor} >= 0`),
  ],
);
```

On PostgreSQL 18+, `.default(sql\`uuidv7()\`)` gives time-ordered ids with better index locality than random UUIDs.

```ts
// src/db/client.ts
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";

export function createDb(connectionString: string) {
  const pool = new Pool({ connectionString, max: 10, connectionTimeoutMillis: 5000 });
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}
```

```ts
// src/repositories/orders.ts
import { and, desc, eq } from "drizzle-orm";
import type { createDb } from "../db/client.js";
import { orders } from "../db/schema.js";

type Db = ReturnType<typeof createDb>["db"];

export function listUserOrders(db: Db, userId: string, limit = 20) {
  return db
    .select({ id: orders.id, totalMinor: orders.totalMinor, createdAt: orders.createdAt })
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(Math.min(limit, 100));
}

export async function findUserOrder(db: Db, userId: string, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  return order;
}
```

```ts
// drizzle.config.ts
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
```

## Python (SQLAlchemy 2 + Alembic)

```
app/core/database.py    # create_async_engine, async_sessionmaker, DeclarativeBase
app/<domain>/models.py  # Mapped[...] columns
alembic/                # alembic init -t async alembic
```

Use `Mapped[...]` with `mapped_column`, `select()` style queries, one `AsyncSession` per request, and `expire_on_commit=False`. If the `python-fastapi` skill is present, it shows the wiring.
