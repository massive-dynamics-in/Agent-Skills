# Testing MongoDB code

## Choose the database

Integration tests run against a real MongoDB, in a database used only for tests. Options, in the order the project usually prefers:

1. An existing server given by `MONGODB_TEST_URI`.
2. A throwaway instance in CI (service container).
3. `mongodb-memory-server` (use a replica set if you test transactions).

`conventions.md` may restrict which of these are allowed.

## Guard against the wrong database

```ts
// tests/helpers/db.ts
import mongoose from "mongoose";

export async function connectTestDb() {
  const uri = process.env.MONGODB_TEST_URI;
  if (!uri) throw new Error("MONGODB_TEST_URI is not set");

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  if (!mongoose.connection.name.endsWith("_test")) {
    await mongoose.disconnect();
    throw new Error("Test database name must end with _test");
  }
  await mongoose.syncIndexes();
}

export async function clearTestDb() {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
}

export const closeTestDb = () => mongoose.disconnect();
```

Import the models before calling `connectTestDb` so `syncIndexes` sees them.

```ts
// tests/unit/id.test.ts
import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { idSchema } from "../../src/schemas/id.js";

describe("idSchema", () => {
  it("accepts an ObjectId and nothing else", () => {
    expect(idSchema.safeParse(new Types.ObjectId().toString()).success).toBe(true);
    expect(idSchema.safeParse("3f1c9e0a-8b7d-4c5e-9a2b-1d6f0e4c7a11").success).toBe(false);
  });
});
```

## What to test

- Model rules: required fields, enums, unique indexes (expect code `11000`).
- Repository queries: filtering, sorting, pagination, ownership scoping.
- Conditional updates: the second attempt must not match.
- Soft-deleted records do not appear in reads.
- Migrations: `up`, `down`, `up` on seeded data.

Test files sharing one database must not run in parallel (`fileParallelism: false`), or give each worker its own database.
