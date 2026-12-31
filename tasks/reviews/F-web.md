# F-web: the base of the web app

Head of the code: `bd8a020` on `work/t-004-web`. Types, lint, 267 unit tests, 23 tests of the built server and worker, the build and the production image pass.

**Done**, all seven steps: pages made on the server, the same for everybody, with a CSP by sums, ETag, br and gzip, one minute at the CDN, 404, 405, 503 and 308, `/hc`; five languages with addresses of
their own; frame, menus and the place of the player outside the router; session after the first paint; fonts; manifests, icons, service worker; the first page and a search over a stand-in of the 114 Surahs.
`/en` weighs **119.0 kB** (br, no fonts, HTML included), under the limit of 120, which a test holds. **One kB is left:** the player and new parts of the frame have to load when they are needed.

Walked through in Chrome (desktop) and WebKit (iPhone 14): search, change of language, Back, account menu, no script, no connection, a script or data that does not come. Pictures of light, dark and Persian
in both; Chinese and Bangla in WebKit only; the keyboard and a slow line (first words after 1.1 s, nothing moves) in Chrome only. 23 rules were broken on purpose; two breaks went unnoticed at first, and
their tests now notice them.

**Differs from the brief**
- `/` and other addresses without a language answer 200 with a small page that lists the languages. Its script leads on by the remembered choice, then the browser: a redirect would depend on who asks.
- Chinese: the list of all Surahs needs 1.6 MB of the font in 33 slices. It loads after the page and is left out for whoever saves data. Consider the font of the device first.
- `docs/RUNNING.md` has the settings of the web server, which does not start without `APP_BASE_URL` and `API_ORIGIN`.

**Settled**
- Which Chinese for zh-TW? Simplified: closer than English.
- Back to an address from before a change of language? The chosen language stays and the address follows.
- The language of the account on a new device? Taken once, unless one was chosen there.
- Sign-out or the end of a session? The page stays and the sound goes on; only another person gets a new page.
- Places that are not built? Left out of the menus, and there by themselves with their file.
- A script that does not come? The page is loaded once more, at most once a minute.

**Not checked**: the real API (a fake one answered), a real phone, installing by hand, a screen reader, the CDN. The texts are drafts (`docs/i18n-review.md`). No automated test covers the 503 page or
hydration; both were seen in the browsers only.

**Needed from others**
- `menu`, `in-time`, `api-query`, `api-mutation`, `running-saves` and most of their tests are copies from `apps/admin`: they belong in a shared package.
- `packages/ui`: `BOX` and `BARE` without the forms behind them (20 kB; the search box repeats their classes).
- `packages/api-client`: a `fetch` that can be passed in. The server now wraps the global one to hand on the country.
- Every visitor without a session costs the API one `POST /v1/auth/refresh` for each page load, answered with 401.
- Product owner: Persian readers see the names of the Surahs in Latin letters beside the Arabic (`LOC-6`). Is that wanted?

**For the next slice**: `apps/web/AGENTS.md`, "The web app". C7 replaces the inside of `src/lib/surahs.ts` and deletes `src/server/stand-in`. The player goes into `components/player/PlayerPlace.tsx`.
The hosts for sound go into `MEDIA_ORIGINS`. The `.env.stg` and `.env.live` files hold `REPLACE_ME` for `API_ORIGIN` and `MEDIA_ORIGINS`.
