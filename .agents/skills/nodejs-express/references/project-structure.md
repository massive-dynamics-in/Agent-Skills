# Express project structure

```
src/
├── server.ts
├── app.ts
├── config/env.ts
├── routes/index.ts, users.ts, products.ts
├── controllers/users.ts, products.ts
├── services/users.ts, products.ts
├── schemas/users.ts, pagination.ts
├── middlewares/validate.ts, error-handler.ts, authenticate.ts
└── utils/response.ts, logger.ts, errors.ts, shutdown.ts
```

`env.ts`, `logger.ts`, `errors.ts` and `shutdown.ts` come from the `nodejs` skill.

```bash
npm install express helmet cors express-rate-limit pino-http zod pino jose
npm install -D @types/express @types/cors supertest @types/supertest
```

## Response shape

Every response follows the `api-design` shapes: successes through `sendSuccess`, errors through the error handler below.

```ts
// src/utils/response.ts
import type { Response } from "express";

/** Every success response goes through here, so the shape stays the same. */
export function sendSuccess(res: Response, data: unknown, status = 200, meta: object = {}) {
  res.status(status).json({ success: true, data, meta });
}
```

## One resource, end to end

```ts
// src/schemas/users.ts
import { z } from "zod";

export const createUserSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z.email(),
});
export const userParamsSchema = z.object({ id: z.uuid() });

export type CreateUserInput = z.infer<typeof createUserSchema>;
export interface User extends CreateUserInput {
  id: string;
}
```

```ts
// src/services/users.ts
import { randomUUID } from "node:crypto";
import type { CreateUserInput, User } from "../schemas/users.js";
import { conflict, notFound } from "../utils/errors.js";

// Replace this Map with your data access layer.
const users = new Map<string, User>();

export async function createUser(input: CreateUserInput): Promise<User> {
  if ([...users.values()].some((user) => user.email === input.email)) {
    throw conflict("Email already registered");
  }
  const user = { id: randomUUID(), ...input };
  users.set(user.id, user);
  return user;
}

export async function getUser(id: string): Promise<User> {
  const user = users.get(id);
  if (!user) throw notFound("User not found");
  return user;
}
```

```ts
// src/middlewares/validate.ts
import type { RequestHandler } from "express";
import type { z } from "zod";
import { AppError } from "../utils/errors.js";

type Source = "body" | "params" | "query";

export function validate(source: Source, schema: z.ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map(({ path, message }) => ({ field: path.join("."), message }));
      throw new AppError(422, "VALIDATION_FAILED", "Invalid request", details);
    }
    res.locals[source] = result.data;
    next();
  };
}
```

```ts
// src/controllers/users.ts
import type { Request, Response } from "express";
import type { CreateUserInput } from "../schemas/users.js";
import * as usersService from "../services/users.js";
import { sendSuccess } from "../utils/response.js";

export async function create(_req: Request, res: Response) {
  sendSuccess(res, await usersService.createUser(res.locals.body as CreateUserInput), 201);
}

export async function getById(_req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  sendSuccess(res, await usersService.getUser(id));
}
```

The `as` is safe only because `validate` ran on the route; keep them together.

```ts
// src/routes/users.ts
import { Router } from "express";
import * as users from "../controllers/users.js";
import { validate } from "../middlewares/validate.js";
import { createUserSchema, userParamsSchema } from "../schemas/users.js";

export const usersRouter = Router();

usersRouter.post("/", validate("body", createUserSchema), users.create);
usersRouter.get("/:id", validate("params", userParamsSchema), users.getById);
```

```ts
// src/routes/index.ts
import { Router } from "express";
import { productsRouter } from "./products.js";
import { usersRouter } from "./users.js";

export const apiRouter = Router();
apiRouter.use("/products", productsRouter);
apiRouter.use("/users", usersRouter);
```

```ts
// src/middlewares/error-handler.ts
import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, notFound } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export const unknownRoute: RequestHandler = () => {
  throw notFound("Route not found");
};

function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  // body-parser errors (bad JSON, payload too large) carry a 4xx status
  const status = (err as { status?: number }).status;
  if (status && status >= 400 && status < 500) {
    return new AppError(status, "BAD_REQUEST", "Invalid request");
  }
  return new AppError(500, "INTERNAL_SERVER_ERROR", "Something went wrong");
}

export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) return next(err);

  const requestId = req.header("x-request-id") ?? randomUUID();
  const { status, code, message, details = [] } = toAppError(err);
  if (status >= 500) logger.error({ err, requestId }, "unhandled error");
  res.status(status).json({ success: false, error: { code, message, details, requestId } });
};
```

## Paginated list

Every list takes `page` and `limit` and puts `{ page, limit, total }` in `meta`.

```ts
// src/schemas/pagination.ts
import { z } from "zod";

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;
```

```ts
// src/services/products.ts
import type { PageQuery } from "../schemas/pagination.js";

export interface Product {
  id: string;
  name: string;
}

// Replace with your data access layer. Let the database sort by a unique key, skip and limit.
const products: Product[] = [
  { id: "1", name: "Desk" },
  { id: "2", name: "Chair" },
  { id: "3", name: "Lamp" },
];

export async function listProducts({ page, limit }: PageQuery) {
  const start = (page - 1) * limit;
  return { items: products.slice(start, start + limit), total: products.length };
}
```

```ts
// src/controllers/products.ts
import type { Request, Response } from "express";
import type { PageQuery } from "../schemas/pagination.js";
import * as productsService from "../services/products.js";
import { sendSuccess } from "../utils/response.js";

export async function list(_req: Request, res: Response) {
  const query = res.locals.query as PageQuery;
  const { items, total } = await productsService.listProducts(query);
  sendSuccess(res, items, 200, { ...query, total });
}
```

```ts
// src/routes/products.ts
import { Router } from "express";
import * as products from "../controllers/products.js";
import { validate } from "../middlewares/validate.js";
import { pageQuerySchema } from "../schemas/pagination.js";

export const productsRouter = Router();

productsRouter.get("/", validate("query", pageQuerySchema), products.list);
```

## App and server

```ts
// src/app.ts
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
import { errorHandler, unknownRoute } from "./middlewares/error-handler.js";
import { apiRouter } from "./routes/index.js";
import { logger } from "./utils/logger.js";

export const app = express();

app.disable("x-powered-by");
app.use(pinoHttp({ logger }));
app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
app.use(express.json({ limit: "100kb" }));

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
app.use("/api/v1", apiRouter);

app.use(unknownRoute);
app.use(errorHandler);
```

```ts
// src/server.ts
import { app } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { handleShutdown } from "./utils/shutdown.js";

const server = app.listen(env.PORT, (error) => {
  if (error) throw error;
  logger.info({ port: env.PORT }, "server listening");
});

handleShutdown(server);
```
