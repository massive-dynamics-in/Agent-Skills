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
