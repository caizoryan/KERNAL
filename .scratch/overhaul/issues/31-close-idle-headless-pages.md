# 31: Close idle headless pages

Status: ready-for-agent

**Phase:** 4. **Blocked by:** 30, recommended so the lifecycle is testable. **Effort:** S.

## What to build

`server/headless.js` opens a hidden page per Document the first time an agent asks for a screenshot or results, and only closes it when the browser disconnects or the service closes (perf audit item 11). From then on it is a second client re-evaluating every edit. Close a page after `idleMs` with no `ensure` call. The default is 60 s, a `createHeadless` option. The next `ensure` reopens it. Close the browser itself once no pages remain and it has been idle too.

`viewer-results.js` must cope with its headless viewer going away. Don't wait for a socket that closed; reopen through `ensure`.

## Acceptance

- [ ] Fake-clock tests: idle closes the page; a request in the window keeps it; a request after close reopens it; `close()` during a pending open is safe.
- [ ] Agent screenshot/results still work after a close and reopen (an existing agent-tools test, or a new one).
- [ ] `npm test`, `git diff --check`.

## Comments
