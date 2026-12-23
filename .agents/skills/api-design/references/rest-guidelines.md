# REST guidelines

## URLs

`/api/v1/order-items`, `/api/v1/orders/{id}/items`. kebab-case, no trailing slash, nest at most one level. Real actions that are not CRUD: `POST /orders/{id}/cancel`.

## Methods

| Method | Use | Idempotent | Success |
|---|---|---|---|
| GET | read | yes | 200 |
| POST | create or action | no | 201 + `Location`, 200 or 202 |
| PUT | replace | yes | 200 or 204 |
| PATCH | partial update | not guaranteed | 200 |
| DELETE | remove | yes | 204 |

## Errors

| Status | Meaning |
|---|---|
| 400 | malformed request |
| 401 | not authenticated |
| 403 | authenticated, not allowed |
| 404 | not found (also to hide existence) |
| 409 | conflict |
| 422 | valid syntax, invalid content |
| 429 | rate limited, with `Retry-After` |
| 500 | unexpected; no internal details |

Invalid input is 422. 400 is only for a request that cannot be parsed, such as malformed JSON.

## Response shapes

Every response with a body has one of two shapes, in every backend.

```json
{ "success": true, "data": { "id": "1", "title": "Desk" }, "meta": {} }
```

```json
{ "success": true, "data": [], "meta": { "page": 1, "limit": 20, "total": 134 } }
```

```json
{ "success": false, "error": { "code": "VALIDATION_FAILED", "message": "Invalid request", "details": [{ "field": "email", "message": "Invalid email" }], "requestId": "..." } }
```

- `data` is the record or the array. `meta` is `{}` unless the response is a list.
- `code` is stable and machine-readable; `message` is for developers, so a UI translates by `code`. Invalid input is `VALIDATION_FAILED`, an unexpected error `INTERNAL_SERVER_ERROR`.
- `details` lists invalid fields, and is empty or omitted otherwise. `requestId` is the `x-request-id` header, or a new id.
- Every error uses this shape, including unknown routes, rate limits and crashes. 204 has no body, and health checks are exempt.

## Key casing

Keys follow the backend's language. Never mix the two in one API; a client uses the keys its backend sends.

| Backend | Keys | Examples |
|---|---|---|
| Express, NestJS, Next.js | camelCase | `createdAt`, `requestId`, `nextCursor` |
| FastAPI and other Python | snake_case | `created_at`, `request_id`, `next_cursor` |

The words `success`, `data`, `meta`, `error`, `page`, `limit` and `total` are the same in both. Query parameters and sort fields use the same casing as the keys.

## Pagination, filtering, sorting

- Page: `?page=2&limit=20`, with `meta: { page, limit, total }`. Cursor, for large or changing data: `?cursor=abc&limit=20`, with `meta: { limit, nextCursor }`.
- Default 20, maximum 100. Sorting is deterministic with a unique tiebreaker.
- `?status=paid&sort=-createdAt` (`-created_at` from Python). Only allowlisted fields.

## Data formats

ISO 8601 UTC timestamps, string ids, money as minor units plus currency code.

## Compatibility

Adding optional fields is safe. Removing, renaming, retyping, tightening validation or changing defaults is breaking: version it, and announce deprecations with `Deprecation` and `Sunset` headers.

## Calling APIs

One client per API, with a base URL, a timeout and error handling in one place: axios in JavaScript and TypeScript (frontend and backend), `httpx` in Python, `dio` in Flutter. An existing project keeps the client it has.

## Reliability

- `Idempotency-Key` for payments and other side-effecting POSTs.
- `ETag` with `If-Match` to prevent lost updates.
- Long work: `202 Accepted` plus a status resource.
- Webhooks: sign them, retry with backoff, and let receivers deduplicate by event id.
