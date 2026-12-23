# Schema design, indexes and queries

## Embed or reference

| Embed when | Reference when |
|---|---|
| data is read together | data is queried on its own |
| the child list is small and bounded | the list grows without limit |
| the child has no life of its own | many parents share it |

Never let an array grow without bound (documents are capped at 16 MB, and large arrays are slow long before that). Duplicating a few stable fields for reads is fine if you decide who updates the copies.

## Indexes

- Compound indexes follow ESR: Equality, Sort, Range.
- An index on `{a, b}` already serves queries on `a`; drop redundant ones.
- Unique constraints are unique indexes, not application checks. Catch error code `11000` and return 409.
- TTL indexes for sessions and temporary records; partial indexes for subsets.
- Verify with `.explain("executionStats")`: you want `IXSCAN`, and documents examined close to documents returned.

## Queries

- Avoid N+1: batch with `$in`, `populate` with a field list, or `$lookup`.
- Update with operators (`$set`, `$inc`, `$push`) instead of read, modify, save.
- Put preconditions in the filter and check `matchedCount`; this avoids races without a transaction.
- `bulkWrite` for batches.
- Cursor pagination on large collections; `skip` gets slower as it grows.
- Aggregations: `$match` and `$sort` first so indexes are used; `$project` early only when it reduces data.
- Escape user input used in `$regex`; unanchored or case-insensitive regex cannot use indexes well. Never use `$where`.

## Transactions

Needed only when several documents must change together. They require a replica set (or sharded cluster).

```ts
await mongoose.connection.transaction(async (session) => {
  await AccountModel.updateOne({ _id: from }, { $inc: { balance: -amount } }, { session });
  await AccountModel.updateOne({ _id: to }, { $inc: { balance: amount } }, { session });
});
```

Keep them short, pass `session` to every operation, run operations one at a time, and make no external calls inside (the callback can be retried).

## Soft delete

If records must be recoverable, add a `deletedAt` field (or a soft-delete plugin), filter it in every read including `populate` and `aggregate`, and make unique indexes partial.

## Errors to map

| Error | HTTP |
|---|---|
| `ValidationError` | 422 |
| `CastError` (bad ObjectId) | 422; validating ids first prevents it |
| code `11000` | 409 |

## Security

Least-privilege database user per service, TLS, authentication enabled, never exposed to the public internet, backups that have been restored at least once.
