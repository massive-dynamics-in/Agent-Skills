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

## Next.js

Set `output: "standalone"` in `next.config.ts`, keeping the other options. `NEXT_PUBLIC_*` values are fixed at build time, so pass them as build arguments.

```dockerfile
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_API_URL
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
```

## Vite SPA (nginx)

The build output is static files. `VITE_*` values are fixed at build time.

```dockerfile
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.30-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
```

```nginx
# nginx.conf
# nginx.conf
# Built files have hashed names and are cached for a year; everything else is checked on each load.
map $uri $cache_control {
  ~^/assets/ "public, max-age=31536000, immutable";
  default "no-cache";
}

server {
  listen 8080;
  root /usr/share/nginx/html;
  server_tokens off;

  # A location with an add_header of its own drops all of these, so every header is set here.
  add_header Cache-Control $cache_control;
  add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
  add_header Strict-Transport-Security "max-age=31536000" always;
  add_header X-Content-Type-Options nosniff always;
  add_header Referrer-Policy strict-origin-when-cross-origin always;
  add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;

  location /assets/ {
    try_files $uri =404;
  }

  # A PWA's manifest; nginx has no content type for it.
  location = /manifest.webmanifest {
    default_type application/manifest+json;
  }

  location / {
    try_files $uri /index.html;
  }
}
```

If the app calls a relative `/api`, route that path to the backend with a `location /api/` block or at the load balancer.

The Content Security Policy allows only the app's own origin. Name each other origin the app uses, such as an absolute `VITE_API_URL` in `connect-src` or an image CDN in `img-src`, and check the browser console after a change: a blocked request is reported there. Add `includeSubDomains` to `Strict-Transport-Security` only when every subdomain serves HTTPS.

## .dockerignore

```
node_modules
.next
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
