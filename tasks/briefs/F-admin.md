# F-admin · The admin app and the /design page

Worktree `wt-admin`, branch `work/t-004-admin`. Yours: `apps/admin`, `packages/start`. Not yours: `packages/ui` and `packages/api-client` (F-kit works
there; what you need from them goes to the coordinator, or wait for the merge of its first slices and take `work/v1` in).

The admin app is made from the frame of the owner's newer work app (path in your prompt, read only, for you alone: `apps/web`, `packages/start`). What is
in `apps/admin/src` now is a stopgap and goes. Port 3001, proxy `/v1` to the API, versions from the catalog.

**Take over**, rewritten for us: `App`, `Document`, router, `Page`, `Part`, `Loaded`, `ErrorNotice`, `AppLink`, `Later`, `Lists`, the
frame (`components/shell`: sidebar, bar on the phone, menu sheet, account menu, notices, page boundary, broken pages, the frame of public pages), the theme,
i18n with a dictionary, `api-query`, `api-mutation`, `running-saves`, `errors`, `focus`, `navigation`, `paths`, the registry of modules with areas and
permissions, the sign-in page, their tests.
**Leave out**: companies and tenants, workspace names, modules that are bought, suspended companies, approvals, setup, everything of HR, files and
imports, pickers for people, service workers, kept pages, the picture of a page that is taken over later, asking ahead before the app is there. This is an app for a
few staff members: when a mechanism only serves the last 200 ms, leave it out. Of `packages/start` take what is needed for the small script that sets the
theme before the first paint, and for pages that the build writes as files, if that stays small.

**The session** is ours: `packages/api-client` holds the access token in memory and restores it with the refresh cookie (`restoreSession`,
`setAccessToken`, `configure({onSignedOut})`). Keep the rules of the source that protect people: one document, one session; a new page load at sign-out
and when another tab signs out or signs in as somebody else; a page from the back-forward cache asks again. Navigation and pages follow
the permissions of `GET /v1/me` (look at what it answers; if permissions are missing there, say so to the coordinator and go on against a double).
Somebody without any permission is told so and sent to the web app (`ADM-15`).

Slices:
1. Frame, sign-in, session, the query wrappers, errors, a home page, "not found", with tests. Lint with `apiCallsThroughHooks`.
2. **`/design`**: every part of `packages/ui` in all its states, one page per kind with an index on top, as in the source
   (`src/modules/design-demo`), with samples about Surahs, reciters, playlists and staff. In development only, in no build (a test or a check of the
   bundle proves it). It opens without signing in. On top: light and dark, left to right and right to left, and the palettes (F-kit makes them as
   `data-palette` on the root). A part of `packages/ui` that is missing there fails a test.
3. The screens for groups, their permissions and members, users, and the audit log if its route exists: lists with filters, detail, create, edit,
   delete with a question. The API is in `packages/api-client/openapi.json` (`ACL-*`, `ADM-12` to `ADM-15`).

Look at your pages in a real browser (playwright-core from the catalog; Chromium and WebKit are in the user's cache of Playwright, or use the installed
Chrome) at phone and computer width, light and dark, and with the keyboard, against a real API on ports of your own. Done when types, lint, tests
and the build pass. After slice 1 send the coordinator a message with the commit, then go on.
