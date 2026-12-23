# Project conventions (edit or delete this file)

These override the rest of the `mongodb` skill.

## Database is provided by the user

- Never create, install, start or provision MongoDB: no `mongod`, `docker run mongo`, compose service, `mongodb-memory-server`, testcontainers, cloud provisioning or service manager commands.
- Before writing or running anything that connects, check for a configured URL (`.env`). If there is none, ask for the URL and database name.
- If a connection fails, report it and ask the user to fix their service.
- Tests use the user's server with a separate `_test` database.
- Env vars: `MONGODB_URI`, `MONGODB_DB_NAME`. Only placeholders in `.env.example`.

## Access

- Application code uses Mongoose only (Beanie in Python). No raw driver calls outside migration files.

## Soft delete with mongoose-delete

Apply to every model that holds business data. Never hard-delete those documents.

In Python, follow the Beanie soft delete section of the `python-fastapi` skill's `conventions.md`, if present.

```ts
import mongooseDelete from "mongoose-delete";

schema.plugin(mongooseDelete, {
  deletedAt: true,
  deletedBy: true,
  overrideMethods: "all",
  indexFields: ["deleted", "deletedAt"],
});
schema.index({ email: 1 }, { unique: true, partialFilterExpression: { deleted: false } });
// Queries filter with `deleted: { $ne: true }`, which cannot use the partial index.
schema.index({ email: 1, deleted: 1 });
```

- Delete with `doc.delete(userId)` or `Model.deleteById(id, userId)`; restore with `restore()`.
- `deleteOne`, `deleteMany`, `findOneAndDelete` and `findByIdAndDelete` are still hard deletes. Do not use them.
- `populate` does not apply the plugin's filter. Add `match: { deleted: { $ne: true } }`.
- The plugin's `aggregate` hook prepends a `$match`. It fails on an empty pipeline and on pipelines that must start with `$geoNear` or `$search`; test aggregations.
- Deleting a parent does not cascade. Handle children in the method layer.
- `Model.delete({})` soft-deletes everything. Never pass an unchecked filter.
- Do not enable Mongoose's `sanitizeFilter`. It breaks the plugin's `deleted` filter.

## Migrations

- `migrate-mongo` only. When adding soft delete to an existing collection, backfill `deleted: false`.
