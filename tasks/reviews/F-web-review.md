# Review of F-web, the base of the web app

State reviewed: `9f43795`, against `work/t-004-foundation`. Production build, real API and development stack, Chrome 159 (1280 x 800) and WebKit 27.2 (`iPhone 14`).

**Interim: not finished, no verdict yet.** Open: session, frame (keyboard, 200 %, 320 px, themes), service worker, weight, faults put in.

## Findings so far

1. **Back always leads to the top of the list.** `/en` scrolled to 2500, to the search, Back: 0. Both browsers, every time, also without a change of language. In a list of 114 Surahs the place is lost with each one that is opened. Cause not known yet.
2. **A change of language can throw the reader to the top**, although `src/lib/language.ts:31` asks for `scroll: false`. From 2000 to 0 in Chrome each time the files took 400 ms, and in some rounds of both browsers without a delay. Cause not known yet.
3. **A test is in the production build.** `import.meta.glob("/src/**/messages.*.ts")` in `src/lib/i18n/index.ts:17` also takes `messages.test.ts`, and Vitest with it: `messages.test-*.js`, 264 kB in `dist/client/assets` (69 kB br) and 599 kB on the server.
4. **`/en/search?q=a&q=b` answers 503.** `q` is a list then, and `findSurahs` breaks on it (`src/modules/listening/search/SearchPage.tsx:24`). Anybody can make 5xx answers with an address.
5. **The server writes nothing when a page fails.** With the API down, slow, or answering 500 the page is a right 503, and the log of the server stays empty: `PartBroken` logs in `onSettled`, which only the browser runs (`src/components/shell/Broken.tsx:20`).

Small:
- After "Try again" on a broken page, or under the languages in the footer, the focus is on `<body>`.
- An address that ends in a dot and letters (`/en/p/abc.def`, `/en.html`) gets an empty 404, a white page.
- On SIGTERM the server takes new requests for 3 s and then ends, whatever is still running; it waits as long when nothing runs.

## Seen to be right

- One page for everybody: the same bytes, headers and ETag with cookies, languages, `Authorization`, country, foreign `Host` and forwarded headers, on 7 addresses, 8 times each, and after a new start. 304, `br`, `gzip`, `q=0`, HEAD, 405.
- No open redirect and no way out of the folder with `..`, `//`, `\`, `%2f`, `%5c`, `%0d%0a`; longer than 16 kB is 431; no loop of 308.
- The API (a fake one in the place of the stand-in, by a patch that was taken back) down, 500, HTML, `null`, hanging, or 9 s late: 503 and `no-store`, after 5 s at the latest. `private` makes the page `private, no-store`. Only the country is handed on. Its address is not in the page, and a text with `</script>` stays text.
- 300 requests at once: about 460 pages a second, 95 % within 1.2 s, no error; memory 780 MB at the top, 210 MB after it.
- Five languages on four pages each: `lang`, `dir`, title, no page wider than the screen, nothing asked of a third party. `/` leads on by choice, browser, English.
- The place of the player, with a tone and a counter in it, outlives pages, Back and Forward, languages, three quick changes, 404, data and texts that do not come. Both browsers.
