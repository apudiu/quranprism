# Review of F-web, the base of the web app

State reviewed: `9f43795`, against `work/t-004-foundation`. Production build, real API and development stack, Chrome 159 (1280 x 800) and WebKit 27.2 (`iPhone 14`). Paths are under `apps/web/`.

**Verdict: merge, but not before 1 to 4 are put right and the tests of 5 are there.** The server, the session, the place of the player and the service worker hold.

## Serious

1. **Back always leads to the top, and a change of language can too.** `src/components/shell/PageBoundary.tsx:34`. `/en` scrolled to 2500, to the search, Back: 0, every time in both browsers. In a list of 114 Surahs the place is lost with each one that is opened. A change of language at 2000 ended at 0 in Chrome each time the files took 400 ms, and in some rounds without a delay in both, although `src/lib/language.ts:19` asks for `scroll: false`. Traced: the skeleton takes the place of the page for about 15 ms, the document is one screen high, and the router's one `scrollTo(0, 2500)` comes just then. So the comment there ("the same page in another language stays until that is there") is not true.
2. **A Chinese reader loads 6.5 MB of fonts, not 1.6.** `src/lib/chinese.ts:24`. One letter, 黮 in the meaning of Surah 81 (`src/server/stand-in/surahs.json:82`), brings the slice `noto-sans-sc-extra`, 4.7 MB, in both browsers. At 1.5 Mbit/s the line is full for 35 s, at the cost of whoever pays for data, and of the sound later (`LSN-15`). At the least that slice has to go from the list; better the font of the device first, as the builder proposes.
3. **A sign-out without an answer tells nobody.** `src/components/shell/AccountMenu.tsx:43` drops what `signOut` returns, and `isLeftOpen` is shown nowhere. With the API 14 s late the menu becomes that of a guest after 10 s, while the cookie `qp_refresh` is still there and good. On a shared computer somebody leaves and believes to be out. The admin app says so and offers to try again (`EndedNotice.tsx`).
4. **`/en/search?q=a&q=b` answers 503.** `src/modules/listening/search/SearchPage.tsx:23`: `q` is a list then. "Try again" does not help. Anybody can make 5xx answers, and alarms, with an address.
5. **What keeps private and failed pages out of the CDN has no test.** `src/server/middleware.ts:158` and `Broken.tsx`. It works today (seen with a fake API), but a private page kept for everybody, a failed page kept for a minute, and a failed page with status 200 all went unnoticed when put in. The catalog with its country blocks builds on this next.

## Middling

6. **`/en` weighs 149.8 kB (br, no fonts), not 119.0.** The test (`e2e/server.test.ts:240`) counts what is named in the HTML: 10.9 + 108.1. Another 30.8 kB in 11 files come by themselves about 100 ms after the page, without a touch: `popup` 9.1, `preventScroll` 5.5, `toaster` 4.1, `dialog` 3.8 and others. It is code for menus that nobody has opened. Either they come with the first press, or the limit is said to be without them: a decision for the coordinator.
7. **After a release, whoever listens cannot open a page that they had not opened before.** Its script is gone (404), the frame says "Something went wrong", and "Try again" loads the page anew: the sound stops (`LSN-12`). The files of the last release have to stay for some days (bucket or CDN), or the worker fetches the few scripts of the pages beforehand. For the player and I1.
8. **The server writes nothing when a page fails.** API down, late or answering 500: a right 503 and an empty log. `src/components/shell/Broken.tsx:19` logs in `onSettled`, which only the browser runs.
9. **A test is in the production build.** `src/lib/i18n/index.ts:16`: the glob also takes `messages.test.ts`, and Vitest with it: 264 kB for the browser (nobody was seen to load it) and 599 kB on the server.

## Small

- After "Try again" on a broken page, or under the languages in the footer, the focus is on `<body>`.
- The first drawing of a 503 page in the browser logs "lazy() module … was not preloaded". The page works.
- A theme that was chosen against the device leaves `theme-color` as the device has it (`src/Document.tsx:32`): a white bar over a dark page.
- An address that ends in a dot and letters (`/en/p/abc.def`, `/en.html`) gets an empty 404, a white page (`src/server/middleware.ts:130`).
- On SIGTERM the server takes new requests for 3 s and then ends, whatever still runs (a page may take 5 s), and waits as long when nothing runs (`src/server/middleware.ts:28`).
- The API gives an account without a chosen language `en`. Such an account in a Persian browser on `/fa` was led to `/en`, which then counts as chosen on the device. The sign-up page has to send `ui_language`.
- Static files have no `nosniff`. `PlayerPlace.tsx:9` names a test file that does not exist; the test is in `App.test.tsx`.

## Seen to be right

- One page for everybody: the same bytes, headers and ETag with cookies, languages, `Authorization`, country, foreign `Host` and forwarded headers, on 7 addresses, and after a new start. 304, `br`, `gzip`, `q=0`, HEAD, 405. No open redirect, no way out of the folder, 431 from 16 kB on, no loop.
- API (a fake one, by a patch that was taken back) down, 500, HTML, `null`, hanging, 9 s late: 503 with `no-store`, after 5 s at the latest. A `private` answer makes the page `private, no-store`. Only the country is handed on. A text with `</script>` stays text. CSP without `unsafe`, and nothing refused in the console but what the test tool put in.
- 300 requests at once: about 460 pages a second, 95 % within 1.2 s, no error; memory 780 MB at the top, 210 MB after it.
- Five languages on four pages each: `lang`, `dir`, title, digits; choice, then browser, then English; the account's language on a new device. Without a script too.
- The place of the player, with a tone and a counter: pages, Back, Forward, languages, three quick changes, 404, missing data, texts and scripts, sign-out here and in another tab. Only somebody else's sign-in makes it anew, as decided.
- Session with the real API: late, down and up again, a refusal of the sign-out, a disabled account (gone at the next load; until then the API itself still answers its token), two tabs, somebody else in another tab. A guest keeps nothing but the scroll keys of the router; nothing goes to a third party.
- 320 px, 200 % text, keyboard, skip link, Escape and focus, reduced motion, both themes from the first frame on, in five languages and both browsers.
- Service worker: keeps `/assets/` and six pages, no data and no page of a person; the new one waits until the old pages are closed; offline pages in the right language; a worker that ends itself is gone.
- The five copied files: four are the same as in the admin app. `api-mutation` differs only in having no permissions.

## Faults put in

40, one at a time, unit tests, build and `e2e` after each, all taken back: 31 noticed, 9 not. Not noticed: private page kept by the CDN; failed page kept by the CDN; failed page as 200; no time limit for the API; worker keeps a 404; `/` drops the search; kept theme not shown before the first drawing; server and browser draw differently; no new page when a script is gone.

## Not checked

A real iPhone (notch, moving address bar, locked screen), installing by hand, a screen reader, a page brought back from the browser's memory (only its unit test), a real CDN, the production image, and whether the texts are good Persian, Bangla, Chinese or French.
