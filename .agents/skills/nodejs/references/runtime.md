# Runtime: config, logging, errors, shutdown

## Environment

```ts
// src/config/env.ts
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((value) => value.split(",").map((origin) => origin.trim())),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
```

- Load files with `node --env-file=.env` (or `tsx --env-file=.env`). In production, inject real environment variables.
- Add every new variable to the schema and to `.env.example` (placeholders only).
- Secrets have no default values.

## Logging

```ts
// src/utils/logger.ts
import { pino } from "pino";
import { env } from "../config/env.js";

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.token"],
});
```

- Log objects, not interpolated strings: `logger.info({ orderId }, "order created")`.
- Levels: `error` needs attention, `warn` is unexpected but handled, `info` is a business event, `debug` is for development.
- Attach a request id to every request log. Log each error once, at the boundary.
- Pretty-print only in development: `npm run dev | npx pino-pretty`.

## Errors

```ts
// src/utils/errors.ts
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (message = "Resource not found") => new AppError(404, "NOT_FOUND", message);
export const conflict = (message: string) => new AppError(409, "CONFLICT", message);
```

- Services throw `AppError`; one boundary handler turns it into a response.
- Unknown errors: log with stack, return a generic 500.
- `uncaughtException` and `unhandledRejection`: log, then exit. Let the supervisor restart.

## Graceful shutdown

```ts
// src/utils/shutdown.ts
import type { Server } from "node:http";
import { logger } from "./logger.js";

export function handleShutdown(server: Server, cleanup: () => Promise<void> = async () => {}) {
  let closing = false;

  const shutdown = (reason: string, exitCode: number) => {
    if (closing) return;
    closing = true;
    logger.info({ reason }, "shutting down");
    setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => {
      cleanup().then(
        () => process.exit(exitCode),
        (err: unknown) => {
          logger.error({ err }, "cleanup failed");
          process.exit(1);
        },
      );
    });
  };

  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => shutdown(signal, 0));
  for (const event of ["uncaughtException", "unhandledRejection"] as const) {
    process.on(event, (err: unknown) => {
      logger.fatal({ err }, event);
      shutdown(event, 1);
    });
  }
}
```

`cleanup` closes database pools, queues and other handles.
