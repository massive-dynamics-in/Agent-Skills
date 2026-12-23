# Authentication and authorization

Prefer a maintained auth provider or library over hand-built auth when the project allows it.

## Passwords

- Argon2id (or bcrypt, cost 12+; note bcrypt ignores input past 72 bytes).
- Minimum length 15 when the password is the only factor, 8 when MFA is also required (NIST SP 800-63B-4). Allow at least 64 characters, no composition rules, no forced periodic changes; reject known-breached passwords.
- Same message and similar timing for unknown user and wrong password.
- Rate-limit and back off on login, registration and reset.
- Reset tokens: random, single use, short lived, stored hashed.
- Offer MFA or passkeys for sensitive accounts.

## Browser sessions

Cookies with `HttpOnly`, `Secure`, `SameSite=Lax` or `Strict`, plus CSRF protection for state-changing requests. New session id on login; invalidate on logout and password change. Avoid tokens in `localStorage`, where any XSS can read them.

## JWT

- Access token about 15 minutes, minimal claims (it is readable by anyone who holds it).
- Pin the algorithm on verify; check `exp`, `iss`, `aud`.
- Refresh token: rotate on every use, store only its hash, revoke the whole family if a used one reappears.
- Strong random secret (32+ bytes) or an asymmetric key pair.

## OAuth / OpenID Connect

Authorization code flow with PKCE, exact redirect URI matching, verify `state` and `nonce`.

## Authorization

- Server-side on every request; hiding a button is not access control.
- Scope queries by owner or tenant: `WHERE id = $1 AND owner_id = $2`.
- Never take role, user id or tenant id from the client.
- Test that user A cannot read, change or delete user B's data.
