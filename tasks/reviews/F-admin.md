# F-admin: report

Branch `work/t-004-admin`; head before this report `b43097b`. Taken in: `work/t-004-kit` up to `9c15cb6`, the API up to `87c4427`. All three slices are done. From the root, everything except `apps/web`: types, lint with the catalog and the format, tests (`apps/admin` 267, `packages/start` 13, `packages/ui` 1194, `packages/api-client` 41) and the build pass.

**Done**
1. Frame, sign-in, session, home, errors (`737a40f`). `packages/start` builds an app of plain files and serves it.
2. `/design`, in seven pages, only in development (`a969b1f`). A test fails when a part of `packages/ui` is missing there; a build that contains the pages fails.
3. Users, groups with permissions and members, audit log with names (`b9ecee1`, `b43097b`). The menu and the pages follow the permissions of `GET /v1/me`.
4. Points from the other reports (`b0f3813`): words for `no_answer`, and also for `unreadable`; `leading-normal`; `playwright-core` is out of the catalog, no browser test is kept. `closeBundle` was `writeBundle` since `a969b1f`.

**Different from the brief:** nothing left out. Added: somebody can also be put into a group from the page of the group.

**Settled, for the owner to look at** (question: answer, why)
- Server rendering for staff: none, plain files; nothing here is for search engines.
- Forgotten password and own account: in the web app; one place for both kinds of people.
- Signed in, but not staff: a notice, and after 10 s to the web app, with "Stay here" (WCAG 2.2.1).
- Staff with an unconfirmed address: offered nothing and told why; the API refuses them everything.
- Home page: the list of what one can open; there are no numbers to show yet.
- Permissions of a group: switches that work at once. Removing a member and deleting a group ask first.
- Own account: "disable" is not offered. Leaving a group oneself is, with a warning; the API protects the last admin.
- Audit log: names as they are now; what is deleted is called so (`PRV-8`). An unknown action is shown as the API writes it. Times are in the reader's zone.
- Addresses (URLs): the filters of the log are in them, a search for an email address is not (personal data).
- Samples on `/design`: the alphabet, no verse (`CMP-6`).

**Checked in browsers** (Chrome at desktop width, WebKit as an iPhone 14), against the real API, with people who have all, some and no permissions: light, dark, right to left, keyboard. The members and the log were seen in light on the desktop and in dark on the phone. 13 rules of slices 2 and 3 were broken on purpose; a test or the build noticed each.

**Not checked:** a screen reader, a real phone, Firefox, long lists on the real API (tests only), the built app behind a real proxy.

**What the next slices have to know**
- `VITE_WEB_URL` is empty for stg and live and has to be set at deployment.
- A new area is a folder in `src/modules/`, entered in `src/modules.ts`; its words are in `*.en.ts`, its permission in `anyOf`.
- After every merge that changes `openapi.json`: `bun run generate` in `packages/api-client`.
- For the kit, harmless and only in development: `Combobox` warns `EFFECT_WRITES_OWN_SOURCE`, and `DataTable` warns `STRICT_READ_UNTRACKED` when a row goes (it calls `rowKey` in an effect). At sign-in Solid warns `ABANDONED_FLIGHTS`.
