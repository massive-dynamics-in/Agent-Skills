---
name: api-design
description: REST API design - resource naming, HTTP methods and status codes, response and error shapes, pagination, filtering, versioning, idempotency and OpenAPI. Use when designing, adding, changing or reviewing HTTP endpoints or an API contract, in any backend framework.
---

# REST API design

Framework-independent contract rules, implemented by every backend skill. An existing API keeps its own style.

## Rules

- Resources are plural nouns; methods express the action.
- Correct status codes; never `200` with an error inside.
- One success shape, `{ success, data, meta }`, and one error shape, `{ success, error }`, in every backend (`references/rest-guidelines.md`).
- Key casing follows the backend's language: camelCase from Node.js, snake_case from Python.
- Every list is paginated with a maximum page size.
- No breaking changes within a published version.
- Document the contract in OpenAPI and keep it in step with the code.

Details: `references/rest-guidelines.md`.

## New endpoint checklist

Path and method, request schema, response schema, status codes, authentication and ownership, pagination and filters, idempotency if it has side effects, rate limit, docs, tests.
