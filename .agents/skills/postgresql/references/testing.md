# Testing database code

Test against real PostgreSQL, the same major version as production. SQLite behaves differently and hides bugs.

## Setup

1. `TEST_DATABASE_URL` points to a database used only by tests (refuse to run unless its name ends in `_test`).
2. Apply the real migrations once before the suite.
3. Isolate each test: truncate the tables it used, or run inside a transaction that is rolled back.

```ts
// tests/helpers/db.ts
import { sql } from "drizzle-orm";
import { createDb } from "../../src/db/client.js";

export function createTestDb() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL must point to a database ending in _test");
  }
  const { db, close } = createDb(url);
  const reset = () => db.execute(sql`TRUNCATE TABLE orders, users CASCADE`);
  return { db, reset, close };
}
```

## What to test

- Constraints reject bad data (check the error code).
- Queries return the right rows, order and page boundaries, including ties.
- Users cannot reach other users' rows.
- A failing step rolls back the whole transaction.
- Migrations apply to an empty database and to seeded data.

Test files sharing one database must not run in parallel, or give each worker its own database or schema.
