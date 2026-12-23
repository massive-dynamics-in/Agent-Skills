# Test strategy

| Level | Checks | Speed | Amount |
|---|---|---|---|
| Static | types, lint | instant | everything |
| Unit | logic and branches | ms | many |
| Integration | modules with real framework and database | seconds | many |
| Contract | API agreement between services | seconds | per boundary |
| E2E | critical user journeys | slow | few |

## Deriving test cases

For each feature walk through:

1. Happy path.
2. Boundaries: empty, zero, one, maximum, maximum + 1.
3. Invalid input and wrong types.
4. Not found, duplicate, conflicting state.
5. Permissions: anonymous, wrong user, right user.
6. Dependency failure and timeout.
7. Concurrency: double submit, retry.
8. Time zones, unicode, long strings.

Written test case format:

| ID | Scenario | Preconditions | Steps | Expected |
|---|---|---|---|---|
| AUTH-01 | wrong password | user exists | submit wrong password | 401, generic message, no token |

## Test data

Build it with small factory functions that accept overrides. Each test creates what it needs. No production data.

## Coverage

Use it to find untested code, not as the goal. Prioritize money, auth, permissions and data writes.

## Flaky tests

Usual causes: sleeps, shared state, order dependence, real network or clock, unawaited promises. Fix the cause; retries only hide it. Quarantine with a ticket if it cannot be fixed now.
