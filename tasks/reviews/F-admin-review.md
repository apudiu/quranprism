**May not be merged yet: two serious faults, both with a small fix. The coordinator can check the fixes; no second review is needed.** Reviewed at `38453fd`.

**Serious**
1. **In a built app nobody gets to the web app (`ADM-15`).** Seen, in a build with the settings as they are: somebody without permissions gets "Go to quranprism" with the address `/`, and the admin app loads itself again every 10 s, without end; "Forgot password?" leads to "Not found" in the admin app. `VITE_WEB_URL` is empty (`apps/admin/src/lib/paths.ts:9`, `NotStaff.tsx:24`), and filling in `.env.live` does not help: `bun run build` does not read that file (tried with a marked address, which is not in the build), though its first line says so. `infra/docker/web.Dockerfile:21` passes on `VITE_API_BASE_URL` alone (read). Wanted: an `ARG`, true comments in `.env.stg` and `.env.live`, and a build that fails without the address.
2. **Editing a group silently takes back what a colleague changed.** Seen, in the database: A opens "Edit", B renames the group, A changes only the description and saves; the old name is back, and nobody is told. `GroupForm.tsx:63` always sends both fields. If the page reads the group again while the form is open, the new name is kept (seen). `PATCH` takes one field alone (read in `openapi.json`), so sending only what was changed is enough.

**Small**
3. `session.tsx:184,198`: signing in and out have no time limit. Seen for signing out: without an answer the button was still off after 35 s, without a word.
4. `api-mutation.ts:402`: a save without an answer for 30 s says "The server could not be reached. Check your connection.", not that the answer did not come in time (seen). "It may have been saved" does follow.
5. `query.ts:17`: only `insufficient_permissions` asks for `/v1/me` again. An account that was disabled keeps the menu, the buttons and the data on screen until its access token ends, at most 15 minutes (seen). Each change is refused, with the reason.
6. `Permissions.tsx:43`: when the permission goes while a switch is pressed, the switches give way to the plain list and no message says that the change was refused (seen). Nothing claims a success.
7. Text at 200 % on the iPhone: the page of a group scrolls 14 px sideways (`Permissions.tsx:78`), and the bar cuts "Grou…" and "Audi…" beside free room (`TabBar.tsx:54`) (seen).
8. `Memberships.tsx:44` finds the group to leave by its name. If names are swapped between two reads, it is another group (only read; the question does name it).
9. For the kit, seen on `/design` from right to left: the text in `Combobox` and in `Select` with search stands at the wrong end, beside the arrow; tables show Persian years (1404), date fields 2026.

**Held, seen with the real API** (Chrome; access tokens of 15 s): another person signing in through the shared cookie or in a second tab, sign-out in one tab, five tabs at once, Back from the browser's memory, a refresh without an answer at the start and in the middle. No token in storage; only the id of the person. Six kinds of people on five addresses each: menu, pages and requests fit the permissions. Double clicks on a switch, create, delete and disable send one request; four switches in a row are all saved; the last administrator is protected in three places; removing oneself leads to the notice for people who are not staff. Built app: `/design` is "Not found", a build with its pages fails, `..` and encoded paths give no file from outside, `index.html` is `no-cache`, no violation of the content policy. Keyboard: focus, Escape and the question about typed text are right. Samples hold the alphabet and no verse. No traces found by search.

**Faults put in: 29, noticed 20.** No test noticed these nine:
- `session.tsx`: the access token stays after the end (:102); a late answer to a restore counts (:116; the client guards this too); other tabs do not hear that a session was ended (:130).
- `sign-out.ts:36` does not ask about typed text. `account.ts:36`: `/v1/me` is not asked at each return to the tab.
- `GroupPage.tsx:36` and `UserPage.tsx:34` without `record`: deleting or disabling no longer notices that the record changed.
- `Members.tsx:108` without the warning for one's own account. `GroupForm.tsx:42`: editing asks for `group:create`.

**Not checked:** screen reader, real iPhone, Firefox, session and changes in WebKit (only its pictures), keyboard in WebKit, the image itself, a real proxy with https, palettes other than green, text at 200 % on `/design`, a sign-in without an answer (only read).
