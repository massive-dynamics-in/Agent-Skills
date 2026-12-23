---
name: devops
description: Docker, Docker Compose, CI/CD with GitHub Actions, environments, deployment, health checks and observability for Node.js and Python apps. Use when writing a Dockerfile or compose file, creating or fixing a CI pipeline, configuring environments, or preparing a deployment or rollback.
---

# DevOps

## Rules

- Build once, deploy the same artifact everywhere; configuration comes from the environment.
- Images are small, pinned, multi-stage and run as non-root.
- CI runs lint, type check, tests and build on every pull request.
- No secrets in images, repos or CI logs.
- Every deployment has a health check and a rollback path.
- Ask before deploying, pushing images, or changing shared infrastructure.

If a database skill's `conventions.md` says databases are user-provided, do not add database services to compose files or CI.

## References

| Task | Read |
|---|---|
| Dockerfiles, compose | `references/docker.md` |
| Pipelines, deployment, observability | `references/ci-cd.md` |
