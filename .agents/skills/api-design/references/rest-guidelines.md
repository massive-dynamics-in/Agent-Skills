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

Pick 400 or 422 for validation and use it everywhere (FastAPI defaults to 422, NestJS to 400).

```json
{ "data": {}, "meta": { "page": 1, "limit": 20, "total": 134 } }
```

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Invalid request", "details": [], "requestId": "..." } }
```

`code` is stable and machine-readable; `message` is for people. RFC 9457 Problem Details is a good alternative for public APIs.

## Pagination, filtering, sorting

- Page: `?page=2&limit=20`. Cursor: `?cursor=abc&limit=20` returning `nextCursor`; prefer it for large or changing data.
- Default 20, maximum 100. Sorting is deterministic with a unique tiebreaker.
- `?status=paid&sort=-createdAt`. Only allowlisted fields.

## Data formats

JSON with one key casing (camelCase for JS clients), ISO 8601 UTC timestamps, string ids, money as minor units plus currency code.

## Compatibility

Adding optional fields is safe. Removing, renaming, retyping, tightening validation or changing defaults is breaking: version it, and announce deprecations with `Deprecation` and `Sunset` headers.

## Reliability

- `Idempotency-Key` for payments and other side-effecting POSTs.
- `ETag` with `If-Match` to prevent lost updates.
- Long work: `202 Accepted` plus a status resource.
- Webhooks: sign them, retry with backoff, and let receivers deduplicate by event id.
