# Node.js best practices

## Event loop

- Request handlers must not do synchronous I/O, large `JSON.parse`, or slow crypto. Use async APIs.
- CPU-heavy work goes to `worker_threads` or a separate worker process.
- Watch for catastrophic regular expressions on user input.

## Concurrency

- Run independent awaits together with `Promise.all`.
- Bound fan-out: process large lists in batches or with a small limiter; never start thousands of requests at once.
- Shared mutable module state breaks with multiple instances. Keep the process stateless; put sessions, rate limits and caches in a shared store when you scale out.

## Outbound calls

Use axios, with one client per external service. It rejects on HTTP error statuses, and needs an explicit timeout because it has none by default. A project that already uses another client keeps it.

```bash
npm install axios
```

```ts
// src/utils/http.ts
import axios from "axios";

/** One client per external service: its base URL and a timeout. */
export function createHttpClient(baseURL: string, timeout = 5000) {
  return axios.create({ baseURL, timeout, headers: { accept: "application/json" } });
}
```

```ts
// tests/unit/http.test.ts
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpClient } from "../../src/utils/http.js";

// A local server stands in for the other service. `/slow` never answers.
const server = createServer((req, res) => {
  if (req.url === "/slow") return;
  res.statusCode = req.url === "/rates" ? 200 : 503;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ eur: 1 }));
});
let baseURL: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

describe("createHttpClient", () => {
  it("returns the body of a successful call", async () => {
    const { data } = await createHttpClient(baseURL).get<{ eur: number }>("/rates");

    expect(data).toEqual({ eur: 1 });
  });

  it("rejects on an error status and on a timeout", async () => {
    await expect(createHttpClient(baseURL).get("/down")).rejects.toMatchObject({ response: { status: 503 } });
    await expect(createHttpClient(baseURL, 50).get("/slow")).rejects.toMatchObject({ code: "ECONNABORTED" });
  });
});
```

Retry only idempotent operations, with exponential backoff, jitter and a cap.

## Streams

Stream large files and exports instead of buffering. Use `pipeline` from `node:stream/promises` so errors and cleanup are handled.

## Background work

- Anything slow or retryable (email, reports, webhooks) goes to a queue (for example BullMQ with Redis), not the request.
- Jobs must be idempotent, with limited retries and a dead-letter path.
- A scheduled job in a multi-instance deployment needs a lock or a single scheduler.

## Performance

- Measure before optimizing (`node --cpu-prof`, `--inspect`, load test).
- Most latency is database or network: check queries, indexes and N+1 first.
- Reuse connections and clients; create them once.
- Watch for memory leaks: unbounded caches, listeners never removed, timers never cleared.

## Dependencies and security

- Fewer is better. Check maintenance and install scripts before adding one.
- Commit the lockfile; use `npm ci` in CI.
- Run `npm audit` in CI and patch high severity findings.
- Never build shell commands or file paths from raw user input. Use `execFile` with an argument array; resolve paths and verify they stay inside the allowed directory.
