---
name: postgresql
description: PostgreSQL database design and access - schema, data types, constraints, indexes, query performance, transactions, migrations and testing, with Drizzle ORM for TypeScript and SQLAlchemy/Alembic notes for Python. Use when working with Postgres tables, SQL, ORM models, migrations or slow queries.
---

# PostgreSQL

If `conventions.md` exists in this folder, read it first. Its rules override this skill. (Delete the file to use community defaults.)

## Rules

- The database enforces integrity: `NOT NULL`, foreign keys, `UNIQUE`, `CHECK`.
- Parameterized queries only. Never build SQL by concatenating input.
- Every foreign key used in joins or cascades has an index.
- Schema changes go through versioned migration files, never manual edits.
- Confirm the target database before any command that writes, migrates or drops.
- Add packages by command (`npm install x`, `pnpm add x` or `yarn add x`, matching the lockfile), never by typing them into `package.json` and running a bare install.

## ORM choice

Use what the project has. For a new TypeScript project this skill uses Drizzle; Prisma is a common alternative (note that Prisma 8 changed its API substantially compared with 7, so read the docs for the installed version). Python uses SQLAlchemy 2 with Alembic.

## Structure

A framework skill decides where files go. `references/project-structure.md` shows where connection, tables and queries belong in each. Migration files are always committed.

## References

| Task | Read |
|---|---|
| Layout, Drizzle setup, Python notes | `references/project-structure.md` |
| Types, constraints, indexes, queries, transactions | `references/best-practices.md` |
| Safe migrations | `references/migrations.md` |
| Tests | `references/testing.md` |
