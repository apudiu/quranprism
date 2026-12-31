---
name: two-copies-of-solid
description: Nothing reacts to a click, or no effect runs in a test: two copies of Solid are loaded
metadata:
  type: project
---

There is no crash. The page or the test looks right, and nothing in it works.

- **In vitest:** whatever in `node_modules` uses Solid has to be in `test.server.deps.inline`, or it runs on a second copy: no effect, no focus, no error.
- **On the first load of the development server:** when vite finds a new dependency while the page loads, it bundles again, and modules that were already fetched keep the older Solid.
  The console may say `You appear to have multiple instances of Solid`. Reload the page. It is not a fault of the configuration, and `resolve.dedupe` does not help. Production builds do not have it.

Related: [[solid-2-pitfalls]]
