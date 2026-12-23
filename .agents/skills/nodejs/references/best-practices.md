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

```ts
const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
if (!res.ok) throw new Error(`Upstream returned ${res.status}`);
```

Retry only idempotent operations, with exponential backoff, jitter and a cap. `fetch` does not reject on HTTP error statuses.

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
