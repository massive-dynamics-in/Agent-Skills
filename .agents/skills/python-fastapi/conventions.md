# Project conventions (edit or delete this file)

These override the rest of the `python-fastapi` skill. Default stack: FastAPI, Beanie, MongoDB, uvicorn.

## Folder layout (by layer, instead of by domain)

```
app/
├── main.py          app, lifespan (init Beanie), routers
├── models/          Beanie Documents and Pydantic schemas
├── routes/          APIRouter per resource: paths, status codes, response_model
├── controllers/     request-level logic: call methods, raise HTTPException
├── methods/         data access and business logic; return documents or None
└── utils/           settings, db init, security, pagination
```

Flow: route -> controller -> method -> model. Dependencies point one way. Methods do not raise `HTTPException`; controllers do not query the database. Keep one list of all Documents in `utils/db.py`.

## Database is provided by the user

- Ask for the MongoDB URL and database name for a new project or a database task. Do not assume `localhost` or reuse an old URL without confirmation.
- Never install, create or start MongoDB: no `mongod`, `docker run`, compose service, `mongodb-memory-server`, `mongomock`, testcontainers or other substitute.
- `MONGODB_URL` and `MONGODB_DB_NAME` come from the environment, with no default URL. Only placeholders in `.env.example`.
- Without a database, verify statically (`python -c "import app.main"`, `app.openapi()`) and say that database behaviour was not exercised.
- Integration tests use a separate `<db>_test` database on the user's server.

## API

- 201 for create, 204 for delete, 404 for missing, 409 for duplicate keys.
- List endpoints take `skip`/`limit` with a capped limit.
