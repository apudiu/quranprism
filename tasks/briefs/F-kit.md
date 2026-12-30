# F-kit · Shared components, the design system, the client

Worktree `wt-kit`, branch `work/t-004-kit`. Yours: `packages/ui`, `packages/api-client`, `docs/DESIGN.md`, `docs/DESIGN-RESEARCH.md`,
`apps/web/AGENTS.md`. Not yours: `apps/*` otherwise, `packages/start` (F-admin makes it).

`packages/ui` was taken over from the owner's newer app (path in your prompt, read only, for you alone), without the parts for pay and
attendance. Its tests pass. Slices, each a commit or a few, in this order:

1. **The client first, others wait for it.** `packages/api-client/src/error.ts` reads `field`, but the API's `FieldProblem` has
   `location` ("body.email") and `message`: give `ApiError.fields` as `{field, message}` with the leading `body.` gone, and fix the
   test. `ApiError` also needs `retryAfter` (seconds, from the header), which forms and queries use. Types and tests pass.
2. **The lint rules** `packages/ui/lint/api-calls.js`, `public-saves.js` and the messages in `index.js` still know a client with `api.GET()`.
   Ours has one function per operation, imported from `@qp/api-client` (`listGroups(...)`). Take the method of each from the `operationId`s in
   `packages/api-client/openapi.json`, so that a GET is only called in `queryFn` and everything else only in `mutationFn` (a route that ends in
   `/preview` or `/verify` may be asked in a `queryFn`). `If-Match` and saves without a session: keep what still has a use with our client, take out
   what has none, together with its tests. `apiCallsThroughHooks` stays the switch for apps with the wrappers. `area-imports`: areas are
   `src/modules/<module>/<area>/`. Lint output is clean: our own rules have no warnings, and the warnings of `solid(reactivity)` are either right and
   fixed, or that rule is off with a reason, as the source of the copy treats it.
3. **Words.** No trace of pay, employees, companies or tenants in comments, tests and sample texts of `packages/ui`; references such as
   "(D79)" or "ADR 0013" become a reason in words, or ours. This app has listeners, Surahs, reciters, translators, playlists, staff.
4. **The design system.** Port `docs/DESIGN.md` and `docs/DESIGN-RESEARCH.md` from the source: all rules with their grounds, rewritten for this
   product (samples about Surahs, reciters, playlists, the admin app). Rules for parts we do not have go. Say on top that it is **locked**: a screen
   puts parts together, and has no colour, size, radius, shadow or motion of its own; a change of a rule is a decision of the owner. Add the
   topics that only this product has, settled from research and usual practice and marked so: Arabic and other right-to-left text (size, line height, mixed
   lines), the verse on screen (Arabic, translation, words added by the translator, footnote marks, the names that must always be seen,
   `PB-24` to `PB-26`, `CMP-7`), the player bar and the full player, lists of Surahs and reciters. The parts of `packages/ui` work right to left: logical
   properties (`ms-`, `pe-`, `start-`) instead of left and right, arrows and progress mirrored where that is right, a test with `dir="rtl"`.
5. **Three palettes**, light and dark each, to choose from: the present green one, and two of your own that suit a calm service for listening
   to the Quran, with no gold-and-green cliché and no neon. One attribute on the root (`data-palette`) switches them, the first stays the standard, and the contrast
   test in `tokens.test.ts` runs over all. Later one stays and the others go, so everything about them is in one place.
6. **`apps/web/AGENTS.md`** (with `CLAUDE.md` as a link to it): rules for screens and packages, at most 6,000 characters, from the source's file,
   for our client and wrappers (`useApiQuery`, `useApiInfiniteQuery`, `useApiMutation`).

Done when types, lint and tests of both packages pass. After slice 1 and 2 send the coordinator a message with the commit, then go on.
