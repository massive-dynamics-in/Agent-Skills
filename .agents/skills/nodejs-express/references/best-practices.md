# Express best practices

## Middleware order

1. request logging / request id
2. security headers, CORS
3. body parsers (with limits)
4. rate limiters
5. routers (authentication and validation per route)
6. unknown-route handler
7. error handler

A middleware either responds, calls `next()`, or throws. Never two of these.

## Authentication and authorization

```ts
// src/middlewares/authenticate.ts
import type { RequestHandler } from "express";
import { jwtVerify } from "jose";
import { AppError } from "../utils/errors.js";

export function authenticate(secret: Uint8Array): RequestHandler {
  return async (req, res, next) => {
    const [scheme, token] = req.headers.authorization?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) throw new AppError(401, "TOKEN_MISSING", "Sign in required");

    try {
      const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
      res.locals.userId = payload.sub;
    } catch {
      throw new AppError(401, "TOKEN_INVALID", "Invalid or expired token");
    }
    next();
  };
}
```

- Also check `issuer` and `audience` when you set them on the token.
- Authentication proves who; authorization decides what. Check ownership in the service on the specific record, not only the role on the route.
- If the `security` skill is present, follow it for token lifetimes, password hashing and cookies.

## Rate limiting

```ts
import { rateLimit } from "express-rate-limit";
import { AppError } from "../utils/errors.js";

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) => next(new AppError(429, "RATE_LIMITED", "Too many requests")),
});
```

The default store is per process. Use a shared store (Redis) with more than one instance.

## Behind a proxy

Set `app.set("trust proxy", 1)` (the exact number of proxies). Never `true`: clients could spoof their IP.

## Responses

- One shape across the API: `sendSuccess` for `{ success, data, meta }`, the error handler for `{ success, error }`. Never call `res.json` with another shape.
- Map records to output objects; never return password hashes or internal fields.
- `201` for creation, `204` with no body for deletion.

## Uploads and downloads

Use a streaming parser with size and type limits (for example `multer` or `busboy`), prefer direct-to-object-storage uploads for large files, and stream downloads with `pipeline`.

## Performance

- Paginate every list endpoint.
- Compress at the proxy or CDN when you have one.
- Set cache headers on cacheable GETs.
- Move slow work to a queue and return `202`.

## Common mistakes

| Mistake | Fix |
|---|---|
| Business logic in route files | move it to a service |
| `try/catch` that sends its own 500 in each handler | throw and let the error handler respond |
| Passing `req.body` to the database | pass validated, allowlisted data |
| Assigning to `req.query` | use `res.locals` |
| `app.listen` inside `app.ts` | listen in `server.ts` |
