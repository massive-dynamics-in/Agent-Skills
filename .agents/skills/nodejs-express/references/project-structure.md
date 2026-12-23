# Express project structure

```
src/
├── server.ts
├── app.ts
├── config/env.ts
├── routes/index.ts, orders.ts, products.ts
├── controllers/orders.ts, products.ts
├── services/orders.ts, products.ts
├── schemas/orders.ts, id.ts, pagination.ts
├── middlewares/validate.ts, error-handler.ts, authenticate.ts
└── utils/response.ts, request-id.ts, logger.ts, errors.ts, shutdown.ts
```

`env.ts`, `logger.ts`, `errors.ts` and `shutdown.ts` come from the `nodejs` skill. `authenticate.ts` is in `references/best-practices.md`.

```bash
npm install express helmet cors express-rate-limit pino-http zod pino jose
npm install -D @types/express @types/cors supertest @types/supertest
npm pkg set scarfSettings.enabled=false --json   # no install analytics from swagger-ui
npm install zod-openapi swagger-ui-express
npm install -D @types/swagger-ui-express
```

Routes need a signed-in user unless they are deliberately public. Add `JWT_SECRET: z.string().min(32),` to the schema in `config/env.ts`, a placeholder to `.env.example`, and a test value to `env` in `vitest.config.ts`.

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

Orders belong to the signed-in user: every query takes the owner, so one user can never read another's.

```ts
// src/schemas/id.ts
import { z } from "zod";

/** A record id. UUIDs here; with MongoDB use the ObjectId `idSchema` of the `mongodb` skill instead. */
export const idSchema = z.uuid();
```

```ts
// src/utils/readiness.ts
import { setTimeout as sleep } from "node:timers/promises";
import { logger } from "./logger.js";

/** What `/ready` asks. Add one where a connection is opened: `.set("database", () => pool.query("select 1"))`. */
export const readinessChecks = new Map<string, () => Promise<unknown>>();

/** Names of the dependencies that cannot be reached. */
export async function failedChecks(limitMs = 2000): Promise<string[]> {
  const tooSlow = async () => {
    await sleep(limitMs, undefined, { ref: false });
    throw new Error("timed out");
  };
  const results = await Promise.all(
    [...readinessChecks].map(async ([name, check]) => {
      try {
        await Promise.race([check(), tooSlow()]);
        return [];
      } catch (err) {
        logger.warn({ err, check: name }, "readiness check failed");
        return [name];
      }
    }),
  );
  return results.flat();
}
```

```ts
// src/schemas/orders.ts
import { z } from "zod";
import { idSchema } from "./id.js";

export const createOrderSchema = z.strictObject({ title: z.string().trim().min(1).max(200) });
export const orderParamsSchema = z.object({ id: idSchema });

export const orderSchema = createOrderSchema.extend({ id: idSchema });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type Order = z.infer<typeof orderSchema>;
```

```ts
// src/services/orders.ts
import { randomUUID } from "node:crypto";
import type { CreateOrderInput, Order } from "../schemas/orders.js";
import { notFound } from "../utils/errors.js";

// Replace this Map with your data access layer.
const orders = new Map<string, Order & { ownerId: string }>();

export async function createOrder(input: CreateOrderInput, ownerId: string): Promise<Order> {
  const order = { id: randomUUID(), ...input };
  orders.set(order.id, { ...order, ownerId });
  return order;
}

export async function getOrder(id: string, ownerId: string): Promise<Order> {
  const order = orders.get(id);
  // Someone else's order is reported as missing, so ids reveal nothing.
  if (!order || order.ownerId !== ownerId) throw notFound("Order not found");
  return { id: order.id, title: order.title };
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
// src/controllers/orders.ts
import type { Request, Response } from "express";
import type { CreateOrderInput } from "../schemas/orders.js";
import * as ordersService from "../services/orders.js";
import { sendSuccess } from "../utils/response.js";

export async function create(_req: Request, res: Response) {
  const input = res.locals.body as CreateOrderInput;
  sendSuccess(res, await ordersService.createOrder(input, res.locals.userId as string), 201);
}

export async function getById(_req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  sendSuccess(res, await ordersService.getOrder(id, res.locals.userId as string));
}
```

The `as` casts are safe only because `authenticate` and `validate` ran on the route; keep them together.

```ts
// src/routes/orders.ts
import { Router } from "express";
import * as orders from "../controllers/orders.js";
import { validate } from "../middlewares/validate.js";
import { createOrderSchema, orderParamsSchema } from "../schemas/orders.js";

export const ordersRouter = Router();

ordersRouter.post("/", validate("body", createOrderSchema), orders.create);
ordersRouter.get("/:id", validate("params", orderParamsSchema), orders.getById);
```

```ts
// src/routes/index.ts
import { Router } from "express";
import { env } from "../config/env.js";
import { authenticate } from "../middlewares/authenticate.js";
import { ordersRouter } from "./orders.js";
import { productsRouter } from "./products.js";

const secret = new TextEncoder().encode(env.JWT_SECRET);

export const apiRouter = Router();
// Public on purpose: a catalogue anyone may read.
apiRouter.use("/products", productsRouter);
apiRouter.use("/orders", authenticate(secret), ordersRouter);
```

Every request has one id, used in its log lines, its error body and the `x-request-id` response header, so a reported error can be found in the logs.

```ts
// src/utils/request-id.ts
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

/** The caller's `x-request-id` when it is a plain token, otherwise a new one. Stable per request. */
export function requestId(req: IncomingMessage, res: ServerResponse): string {
  const current = res.getHeader("x-request-id");
  if (typeof current === "string") return current;

  const sent = req.headers["x-request-id"];
  const id = typeof sent === "string" && /^[\w-]{1,128}$/.test(sent) ? sent : randomUUID();
  res.setHeader("x-request-id", id);
  return id;
}
```

```ts
// src/middlewares/error-handler.ts
import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, notFound } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { requestId } from "../utils/request-id.js";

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

  const id = requestId(req, res);
  const { status, code, message, details = [] } = toAppError(err);
  if (status >= 500) logger.error({ err, requestId: id }, "unhandled error");
  res.status(status).json({ success: false, error: { code, message, details, requestId: id } });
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
// src/schemas/products.ts
import { z } from "zod";

export const productSchema = z.object({ id: z.string(), name: z.string() });

export type Product = z.infer<typeof productSchema>;
```

```ts
// src/services/products.ts
import type { PageQuery } from "../schemas/pagination.js";
import type { Product } from "../schemas/products.js";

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
// src/schemas/api-docs.ts
import { z } from "zod";

const errorSchema = z
  .object({
    success: z.literal(false),
    error: z.object({
      code: z.string(),
      message: z.string(),
      details: z.array(z.object({ field: z.string(), message: z.string() })),
      requestId: z.string(),
    }),
  })
  .meta({ id: "Error" });

export const json = (schema: z.ZodType) => ({ content: { "application/json": { schema } } });

/** A route's success response in the shared envelope, plus the error shape. */
export function responds(status: 200 | 201 | 204, data?: z.ZodType, meta: z.ZodType = z.object({})) {
  const body = data ? json(z.object({ success: z.literal(true), data, meta })) : {};
  return {
    [status]: { description: "Success", ...body },
    default: { description: "Error", ...json(errorSchema) },
  };
}

export const signedIn = [{ bearer: [] }];
export const securitySchemes = { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } as const;
export const pageMetaSchema = z.object({ page: z.number().int(), limit: z.number().int(), total: z.number().int() });
```

```ts
// src/schemas/openapi.ts
import { z } from "zod";
import { createDocument } from "zod-openapi";
import { json, pageMetaSchema, responds, securitySchemes, signedIn } from "./api-docs.js";
import { createOrderSchema, orderParamsSchema, orderSchema } from "./orders.js";
import { pageQuerySchema } from "./pagination.js";
import { productSchema } from "./products.js";

/** The contract. It reuses the schemas that validate, so change a route and its entry together. */
export const openApiDocument = createDocument({
  openapi: "3.1.0",
  info: { title: "API", version: "1.0.0" },
  components: { securitySchemes },
  paths: {
    "/api/v1/products": {
      get: {
        requestParams: { query: pageQuerySchema },
        responses: responds(200, z.array(productSchema), pageMetaSchema),
      },
    },
    "/api/v1/orders": {
      post: { security: signedIn, requestBody: json(createOrderSchema), responses: responds(201, orderSchema) },
    },
    "/api/v1/orders/{id}": {
      get: { security: signedIn, requestParams: { path: orderParamsSchema }, responses: responds(200, orderSchema) },
    },
  },
});
```

```ts
// src/routes/docs.ts
import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { openApiDocument } from "../schemas/openapi.js";

export const docsRouter = Router();
docsRouter.get("/openapi.json", (_req, res) => {
  res.json(openApiDocument);
});
docsRouter.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));
```

```ts
// src/app.ts
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
import { errorHandler, unknownRoute } from "./middlewares/error-handler.js";
import { docsRouter } from "./routes/docs.js";
import { apiRouter } from "./routes/index.js";
import { logger } from "./utils/logger.js";
import { failedChecks } from "./utils/readiness.js";
import { requestId } from "./utils/request-id.js";

export const app = express();

app.disable("x-powered-by");
app.use(pinoHttp({ logger, genReqId: requestId }));
app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
app.use(express.json({ limit: "100kb" }));

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
app.get("/ready", async (_req, res) => {
  const failed = await failedChecks();
  res.status(failed.length ? 503 : 200).json({ status: failed.length ? "unavailable" : "ok", failed });
});
// The API documentation is for people building against it, not for the public internet.
if (env.NODE_ENV !== "production") app.use(docsRouter);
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
