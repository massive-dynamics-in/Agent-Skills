# Docker

## Node.js

```dockerfile
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
```

Adjust the entry file (NestJS: `dist/main.js`).

## Python (uv)

```dockerfile
FROM python:3.13-slim AS build
COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

FROM python:3.13-slim
WORKDIR /app
RUN useradd --create-home app
COPY --from=build /app/.venv ./.venv
COPY app ./app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

Pin the uv image to a specific version for reproducible builds, and match the Python version to the project.

## .dockerignore

```
node_modules
.venv
dist
.git
.env*
coverage
__pycache__
```

## Compose (local development)

```yaml
services:
  api:
    build: .
    ports: ["3000:3000"]
    env_file: .env
    restart: unless-stopped
```

Add backing services with a `healthcheck`, a named volume and `depends_on: { condition: service_healthy }` when the project wants them provisioned locally.

## Rules

- Copy lockfiles before source for layer caching.
- Exec-form `CMD` so signals reach the process.
- Build-time secrets use `RUN --mount=type=secret`, never `ARG` or `ENV`.
- Pin base image versions; rebuild regularly for patches.
