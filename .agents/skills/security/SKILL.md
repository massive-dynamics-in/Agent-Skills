---
name: security
description: Application security - authentication, sessions and JWT, authorization, input validation, injection, XSS, CSRF, SSRF, secrets, headers, dependencies and a security review checklist. Use when building login or permissions, handling user input, files or secrets, exposing an endpoint, or reviewing code for security.
---

# Security

Defensive standards for the applications built in this project.

## Rules

- Deny by default. Check permission on the specific record, on the server, every time.
- Treat all external input as untrusted; validate at the boundary and encode at the output.
- Use established libraries for crypto and auth. Do not invent your own.
- Secrets stay out of code, logs, URLs and client bundles.
- Fail closed, and do not reveal internals in errors.

## References

| Task | Read |
|---|---|
| Passwords, tokens, sessions, permissions | `references/auth.md` |
| Reviewing code or hardening an app | `references/checklist.md` |

When you find a vulnerability outside the current task, report it with its impact and a suggested fix rather than silently ignoring it.
