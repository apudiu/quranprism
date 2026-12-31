# F-web · The base of the web app

Worktree `wt-webapp`, branch `work/t-004-web`, from the joined foundation (it holds the shared components, the client and the API of the foundation). Yours: `apps/web`, `infra/docker/web.Dockerfile` as far as the web app
needs it, `docs/i18n-review.md`. Not yours: `packages/*` and `apps/admin` (say what you need), `apps/api`.

The web app is made from the public site of the owner's newer app (path in your prompt, read only, for you alone: `apps/marketing`). What is in `apps/web/src` now is a stopgap and goes. Read `tasks/plans/V1-CONTRACTS.md`, sections 7 and 8 above all,
`docs/prd/localization.md`, `listening.md` (`LSN-10` to `LSN-15`), `privacy.md` (`PRV-24`), `docs/DESIGN.md`, `apps/web/AGENTS.md`. Port 3002, proxy `/v1` to the API.

1. **Rendered on the server, one page for everybody.** Middleware, headers, a CSP by hashes with `media-src` from the environment (our bucket, approved hosts), `Referrer-Policy: no-referrer`, caching for a CDN, compressed files, 404 and error pages with the right status, health.
   The page never depends on a cookie or on who asks. The country header is handed on to the API.
2. **Five UI languages with addresses of their own** (en, fr, zh-Hans, fa, bn): `/<language>/…`, leading on from addresses without one by the remembered choice, then the browser, then English; `hreflang`, canonical address, `lang` and `dir`; choosing a language keeps the page and does not reload it if a player
   could be running; dictionaries with a test for equal keys, placeholders and plural forms; numbers and dates; the draft texts for what you build, entered in `docs/i18n-review.md` as not reviewed. Religious words carefully: the word for a verse, a Surah, a reciter as Muslims write them in that language.
3. **The frame**: header with search and menu, bottom bar on the phone, footer, account menu, theme, a place for the player that lives **outside the router** and is never made anew (a stand-in that counts, with a test that walks through pages, languages and an error page). Right to left from the first day.
4. **Session** as in the admin app: restored after the page is there, never holding up the first paint or listening; another person in the same browser loads the page anew; everything works without a session.
5. **Fonts** served by us, only the scripts that a page needs: Chinese in slices (Noto Sans SC, OFL), the others are in `packages/ui`.
6. **Installable** (`LSN-13`): manifest per language, icons made by us (simple, own, no text in pictures), a small service worker for the offline page and the files of the app only. It never keeps audio, translation text or anything of a person.
7. A home page that says what this is, with the list of Surahs as a stand-in from a double until C7 is there.

Everything is looked at in Chrome (desktop) and WebKit with `devices["iPhone 14"]`: light, dark, Persian, Chinese, keyboard, without JavaScript, on a slow line. Done when types, lint, tests, build and the production image pass, and the first page of `/en` weighs less than 120 kB compressed without fonts (say what it is).
