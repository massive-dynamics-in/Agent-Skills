---
name: mongodb
description: MongoDB with Mongoose - connection setup, schema design, embedding vs referencing, indexes, queries, aggregation, transactions, soft delete, migrations and testing. Use when working with MongoDB or Mongoose models, queries, indexes, data migrations or database performance, in Node.js; the design guidance also applies to other drivers.
---

# MongoDB (Mongoose)

For Python with Beanie, the design and indexing guidance here applies; code patterns live in the `python-fastapi` skill, if present.

If `conventions.md` exists in this folder, read it first. Its rules override this skill. (Delete the file to use community defaults.)

## Rules

- Design the schema from the queries you will run.
- Validate input before it reaches a filter. Never spread request data into a query or an update.
- Every query on a list has a `limit` and a deterministic sort, backed by an index.
- Read-only queries use `.lean()` and select only needed fields.
- Schema changes that affect existing data ship with a migration.
- Connection strings come from the environment. Confirm the target database before any command that writes, migrates or drops.
- Add packages by command (`npm install x`, `pnpm add x` or `yarn add x`, matching the lockfile), never by typing them into `package.json` and running a bare install.

## Structure

A framework skill decides where files go. `references/project-structure.md` shows where connection, schemas and queries belong in each.

## References

| Task | Read |
|---|---|
| Layout, connection, models | `references/project-structure.md` |
| Schema design, indexes, queries, transactions | `references/best-practices.md` |
| Migrations | `references/migrations.md` |
| Tests | `references/testing.md` |
