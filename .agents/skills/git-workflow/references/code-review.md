# Code review

## Order of priority

1. **Correctness:** does it do what was asked, including edge cases and failures?
2. **Security:** input, access control, secrets, data exposure.
3. **Data:** migrations, transactions, races, backward compatibility.
4. **Tests:** would they catch a regression?
5. **Design:** right layer, duplication, simpler alternative.
6. **Performance:** N+1, unbounded queries, blocking work.
7. **Readability:** naming and clarity. Leave style to the linter.

## Writing findings

Label each `blocker`, `should-fix` or `nit`. Give file and line, the concrete failure, and a suggested fix:

> **blocker** `orders/service.ts:42`: any signed-in user can cancel any order because the query filters only by id. Add `userId` to the filter.

Verify a suspicion before reporting it, or say it is unverified. Comment on code, not people. Say what is good when it is worth repeating.

## Receiving review

Check each comment against the code; fix it, or explain with evidence why not. Do not agree blindly.
