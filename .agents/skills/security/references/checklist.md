# Security review checklist

## Access
- [ ] Every non-public route authenticates.
- [ ] Record-level ownership is enforced (no IDOR).
- [ ] Admin functions check permission server-side.

## Input and injection
- [ ] Schema validation on body, params, query, headers used, and message payloads.
- [ ] Parameterized SQL; no user objects in NoSQL filters.
- [ ] No user input in shell commands, file paths, templates or `eval`.
- [ ] Writes use field allowlists (no mass assignment).

## Web
- [ ] No unsanitized HTML rendering; CSP set.
- [ ] CSRF protection when cookies authenticate.
- [ ] CORS allowlist, never reflecting any origin with credentials.
- [ ] HSTS, `X-Content-Type-Options`, frame restrictions.
- [ ] No open redirects.

## Server-side requests and files
- [ ] User-supplied URLs are allowlisted; private and metadata addresses blocked (SSRF).
- [ ] Uploads limited by size and type, renamed, stored outside the web root.

## Data and secrets
- [ ] No secrets in the repo, client bundle, images or logs.
- [ ] TLS in transit; sensitive data encrypted at rest.
- [ ] Responses expose only needed fields.

## Availability
- [ ] Rate limits, body limits, pagination caps, timeouts.

## Supply chain
- [ ] Lockfile committed; dependency audit in CI.
- [ ] New packages checked for typosquatting and maintenance.
- [ ] CI actions pinned; tokens least-privilege.

## Logging
- [ ] Auth events and permission failures are logged without sensitive values.

Report findings by severity with the file, the attack scenario and the fix.
