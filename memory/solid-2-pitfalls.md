---
name: solid-2-pitfalls
description: What compiles and then breaks silently with Solid 2, its router and solid-query 6 in web and admin
metadata:
  type: project
---

Check an interface against the installed package, not from memory of Solid 1: the old names mostly still look right. `node_modules/solid-js/CHEATSHEET.md` is the short reference.

**solid-query 6** (behind `useApiQuery` and `useApiMutation`; lint keeps the bare ones out)
- `query.data` is no plain read. On a disabled query it never settles, so `onSettled` never comes and the page is dead. On a failed one it throws. An ungated query
  runs on the server too, and the page answers 500.
- `useMutation` is a transaction: a change of state inside it stays off the screen until the request ends, for ever if it began offline.
- `invalidateQueries` does nothing for a query that still waits for its first answer. Cancel it first.
- A listener on the cache runs inside Solid's work. A signal set there needs `ownedWrite: true`, or the development build starts over until the memory is gone.

**State and effects**
- Setters are staged: after `setX(1)`, `x()` is still the old value until the next microtask. A guard against a double click is a plain variable.
- `<Show when={x()}>{(v) => t("k", { n: v() })}</Show>` reads once and stays old when `x` changes but stays true. Only JSX is live: `{(v) => <>{t("k", { n: v() })}</>}`.
- What must happen now, such as leaving the page at sign-out, belongs in the handler and not in an effect.

**Hydration**
- It writes no text and no attribute. A value that differs from the server's is taken for shown and stays wrong, without a warning.
- `value` on a field wipes what was typed. Use `defaultValue`.
- Fields can be typed into before the page is live. Read them with `FormData`, and keep the button off until then, or the browser sends the form itself.

**Router 2**
- The old page and the old address stay until the script of the next one is there. `<Loading on={location.pathname}>` ends that; `useIsRouting` does not.
- `useSearchParams` makes its memos at the first read, which shifts hydration ids. Read `useLocation().search`.
- Every module under `src/routes/` becomes a page, tests too. They go elsewhere.

**Browsers**
- Back can restore a whole page with its memory after somebody else signed in. Playwright switches that cache off unless it is started with
  `ignoreDefaultArgs: ["--disable-back-forward-cache"]`. Without the cache, Back fills the fields again, unless they say `autocomplete="off"`.
- Chrome drops requests (`ERR_NETWORK_CHANGED`) when Docker makes or removes a network on the same machine. A browser test that fails once: look for that.

`ABANDONED_FLIGHTS` and `EFFECT_RELAY_TEAR` in the console of development come from disabled queries and Kobalte's tabs. Any other message is ours.

Related: [[two-copies-of-solid]], [[kobalte-2-pitfalls]]
