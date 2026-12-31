# F-kit: review of `eee2db4`

**Not to be merged yet: 1 to 4 first. They are small, and no second review is needed.** The 27 faults were taken back, and the tree is clean.

**Serious**
1. **A refresh that gets no answer holds everybody** (`api-client/src/request.ts:87`; seen with a double): there is no time limit. The request that waits does not end when its caller aborts, and after a sign-in as somebody else their first 401 waits for the same old refresh. `restoreSession()` at the start of an app hangs too.
2. **The seek bar in Persian** (read): `DESIGN.md:381` and `DESIGN-RESEARCH.md:39` leave it unmirrored, the acceptance of `localization.md` mirrors it. Decided already.
3. **`StatusMark`** is still there (read): `feedback/StatusMark.tsx`, its export and test, `kit.css`, `DESIGN.md` 10. Decided already.
4. **Bismillah** (`DESIGN.md:423`, read): "above the first Ayah as a line without a number", with no exception. In Surah 1 it is Ayah 1, and Surah 9 has none (`CMP-11`, `PB-21`).

**Serious only until F-api is merged** (seen with a double that does what `service.go` and `handler.go` do on this branch)
5. Two tabs that refresh at once: the second gets a 401, which also deletes the new cookie, so both lose the session. A sign-out during a slow refresh leaves a live cookie, and a reload is signed in again. The uncommitted `sessions.go` of F-api (old token valid for a short time, sign-out ends the family) should cure both. I only read it; test both there.

**Small, seen**
6. `request.ts:67,95,117`, `error.ts:20-27`: a 200 that is no JSON throws a `SyntaxError`, also from a refresh; an error body `null`, or `errors` without `location`, throws a `TypeError`. None is an `ApiError`, and the status is lost. A refresh that answers `{}` at the start gives `true` without a token.
7. Calendar in Persian, Chrome at 1280: the names of the weekdays run into each other (`Calendar.tsx:178`; "short" is the whole word there). On the iPhone they just fit, but month and year are grey boxes of the browser (`:112`, `:134`).
8. Persian digits: the time field has them; the date field ("31 دسامبر 2026"), the days of the calendar and the number field do not (`date-text.ts:169`; `LOC-10`, `DESIGN.md` 13.7).
9. When the font of the verse is late, Chrome shows the verse in a font of the device (seen after 5 s; WebKit was still blank). `DESIGN.md:406` and `fonts.css` say never.
10. Lint lets through: `configure` outside `src/lib` (`lint/index.js:166`), `translate-x-4`, `origin-left`, `style={{ left }}`, and `text-[13px]`, `text-[#f00]`, `duration-300`, which the locked design forbids. Alias, namespace, wrapper function and re-export of the client are all caught.

**Small, read:** `DESIGN.md:475` leaves out the edition (`LSN-7`). Section 15 lacks the notices for an extended passage (`PB-20`) and a withdrawn reciter (`PB-32`). Old trade: "Permanent", "Trainee" (`clash.test.tsx:50`), "kind of leave" (`context.ts:24`), staff numbers "E-0042" (tests, `DataTable.tsx:114`, `BulkResult.tsx:25`). No other product or repository is named; the copyright lines of the two new fonts match their packages.

**Faults:** 27 put in, 15 noticed, 11 not, 1 changed nothing that can happen. Not noticed, client: a 429 on refresh ends the session; a refused sign-out refreshes; the repeat loses its body; the repeat loses the caller's signal; `credentials` gone. Not noticed, parts in Persian: knob of the switch, side a sheet slides in from, arrow of an open `<details>`, what a sheet beside a list covers. Also not: `verse` without `direction: rtl`, `verse` without its font.

**Held:** no request went out with another person's token, and no write was repeated except after a 401 for the same person. In Persian, calendar keys, menu, sheet, popover, message, switch and tabs were right in WebKit (iPhone 14) and Chrome.

**Not checked:** a real API or iPhone, a screen reader, sub-menus, the sheet beside a list in a browser, clashing edits by hand (that code was only reshaped), every palette in every state. The kit has no slider yet. For the UI faults only the tests of the parts concerned ran.
