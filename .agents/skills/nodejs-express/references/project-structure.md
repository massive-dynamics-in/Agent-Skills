# Express project structure

```
src/
├── server.ts
├── app.ts
├── config/env.ts
├── routes/index.ts, users.ts
├── controllers/users.ts
├── services/users.ts
├── schemas/users.ts
├── middlewares/validate.ts, error-handler.ts, authenticate.ts
└── utils/logger.ts, errors.ts, shutdown.ts
```

`env.ts`, `logger.ts`, `errors.ts` and `shutdown.ts` come from the `nodejs` skill.

```bash
npm install express helmet cors express-rate-limit pino-http zod pino jose
npm install -D @types/express @types/cors supertest @types/supertest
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
      throw new AppError(422, "VALIDATION_FAILED", "Invalid request", result.error.issues);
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

export async function create(_req: Request, res: Response) {
  const user = await usersService.createUser(res.locals.body as CreateUserInput);
  res.status(201).json({ data: user });
}

export async function getById(_req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  res.json({ data: await usersService.getUser(id) });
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
import { usersRouter } from "./users.js";

export const apiRouter = Router();
apiRouter.use("/users", usersRouter);
```

```ts
// src/middlewares/error-handler.ts
import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, notFound } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export const unknownRoute: RequestHandler = () => {
  throw notFound("Route not found");
};

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, next) => {
  if (res.headersSent) return next(err);

  if (err instanceof AppError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }
  // body-parser errors (bad JSON, payload too large) carry a 4xx status
  const status = (err as { status?: number }).status;
  if (status && status >= 400 && status < 500) {
    res.status(status).json({ error: { code: "BAD_REQUEST", message: "Invalid request" } });
    return;
  }
  logger.error({ err }, "unhandled error");
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Something went wrong" },
  });
};
```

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
