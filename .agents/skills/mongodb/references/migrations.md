# Migrations (migrate-mongo)

```bash
npm install migrate-mongo
npx migrate-mongo init            # creates the config file and migrations/
npx migrate-mongo create add_user_status
npx migrate-mongo status
npx migrate-mongo up
npx migrate-mongo down            # reverts only the last applied migration
```

Follow the config and migration templates that `init` and `create` generate for the installed version. Read the URL and database name from `process.env`.

## Migration file

```js
export async function up(db) {
  await db.collection("users").updateMany(
    { status: { $exists: false } },
    { $set: { status: "active", updatedAt: new Date() } },
  );
}

export async function down(db) {
  await db.collection("users").updateMany({}, { $unset: { status: "" } });
}
```

(Use `module.exports = { up, down }` if the project is CommonJS.)

## Rules

- Migrations use the raw driver. Mongoose defaults, casting, hooks, timestamps and soft-delete filters do not apply, so handle them by hand.
- Do not import application models; they change after the migration is written.
- Idempotent: guard with conditions such as `$exists: false` so a partial run can be repeated.
- Backfill large collections in batches of 500 to 1000 with `bulkWrite`.
- Every `down` reverses `up`, or clearly states why it cannot.
- Create and drop indexes here, matching `schema.index(...)`.
- Breaking changes use expand and contract: add, backfill, switch the code, remove in a later release.
- Never edit a migration that has run in a shared environment.
- Before anything destructive: confirm the target database, say what will be lost, and give the rollback plan.
