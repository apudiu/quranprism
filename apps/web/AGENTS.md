# apps/web: rules for screens and packages

They hold for `apps/web`, `apps/admin` and `packages/**`. **How anything looks is in `docs/DESIGN.md`; it is locked.** Read it before you build or change
a screen. This file is about the code. oxlint enforces what it can (`packages/ui/lint`): do not switch it off, and give a reason beside each exception.

TS strict · Tailwind only, with our tokens · Kobalte behind `packages/ui` · TanStack Solid Query · packages made for Solid first. An outside package gets its
one version in the catalog of the root `package.json`, a workspace says `catalog:`, and what can be seen comes in through `packages/ui` alone.

`packages/api-client` is written by Orval. `openapi.json` is committed, `src/generated/` is not: `bun run generate` after a clone, `make client` after a change of
the API. Each operation is one function with the name of its `operationId`: `listGroups({ page: 2 }, { signal })`.

## Data

- What both apps read and save with is in **`packages/app`** (`@qp/app/api-query`, `api-mutation`, `query`, `in-time`, `menu`, `page`, `focus`, `testing`). An app gives it the state of its session
  (`SessionStateContext`). The admin app adds `permission` to saves: there take `~/lib/api-mutation`.
- **Read** with `useApiQuery` or `useApiInfiniteQuery`, the client's functions inside `queryFn`, with its `signal`. **Write** with `useApiMutation`, inside `mutationFn`.
  A `POST` that ends in `/preview` or `/verify` saves nothing and may be read. Import the functions by name. No `fetch`, no query cache and no client of your own outside `src/lib`.
- `invalidates` is a function and names what has to be read again before "Saved" shows, mostly nothing: after each save all answers count as old, and what is on
  screen is read again. `permission` blocks the save without it: hide the button on `isForbidden`, not on `isBlocked`. Go on in `onSuccess`, which does not run once the
  page is left. One hook saves one thing at a time, so rows with a button of their own are components with their own hook.
- **No optimistic changes.** Show `isPending`, then what the API answers. Only the player's own state, which lives on the device, changes at once.
- **Errors** are `ApiError`: `status`, `code`, `fields` (`{field, message}`, shown under the `Field` with that `name`), `retryAfter` in seconds. Show them with `<ErrorNotice>` and
  its `codes`. Status 0 with the code `NO_ANSWER` is no answer in time. Do not write "could not save" yourself: a save without an answer may have worked, and the notice says so.
- **The session** is that of the app (`src/lib`). Nobody else calls `configure`, `setAccessToken` or `restoreSession`. The last answers
  `false` when nobody is signed in, and throws when nobody knows. The token stays in memory, never in storage.

## The web app

- **Public pages are rendered on the server without knowing who asks**: one page for everybody, so that it can be cached. What belongs to a person, the clock, the width and
  what is stored come in `onSettled`, and must not differ in the first drawing. Load parts with `lazy()`.
- One `QueryClient` for each request on the server, or one visitor gets the answers of another.
- **The player lives outside the router** and is made once. No page, sign-in, change of language or error stops it. Only `packages/player` starts sound (`PB-23`).
- A guest can do everything that needs no account (`LSN-1`). What is kept on the device has a key that begins with `qp.web.`.
- **A page** is a file in `src/routes/[lang]/`, a thin one, and its content is in `src/modules/<module>/<area>/`. It uses `<Page>`: with a `description` search engines may take it, without one
  they may not. Its link goes through `pathTo("/surah/2")`, or `linkTo` while nobody knows whether it is built. `src/lib/navigation.ts` shows a place as soon as its page is there.
- **What everybody sees** is read with a `query` of the router, on the server too: `src/lib/surahs.ts` is the example. An answer that the API calls private makes the page private.
  What belongs to a person is read with `useApiQuery`, which asks once the session is there.
- **Texts**: a folder with `messages.<language>.ts` is an area, and `const t = texts<typeof en>("modules/listening/home")` reads it. `t.plural("found", 3)` takes the form. The five files say
  the same (`messages.test.ts`), and new ones go into `docs/i18n-review.md`.
- **Who is signed in**: `useSession`, and `useMe` for the person. Only a device with the mark `qp.web.signed-in` asks for a session, so a guest causes no request to the API, and all tabs share
  one refresh (`src/lib/tabs.ts`). What a guest may save needs `isForGuests` in `useApiMutation`; what does no harm when it is sent twice has `isRepeatable`.
- **What kind of page an address is** `addressOf` in `src/lib/addresses.ts` says, for the server, its headers, the service worker, the small scripts and the app. Never compare an address by
  yourself: a capital letter gets past it. Every new page goes into its list, and one that is missing is `private, no-store`.
- **A link of a mail** goes through `mailLinkPage` of the server, which takes the token out of the address before the app is there. Leave with `location.replace` alone: after `history.replaceState`
  Chrome shows the token in its history. It belongs to one opening of the link (`guardToken` in `src/lib/mail-token.ts`); read it with `useLink`, and change nothing until something is pressed.
- To send somebody to sign in and back: `comesBack("/sign-in", location)`. What waits for a confirmed address shows `NeedsConfirmed` (`src/components/account`).
- Nothing dynamic inside `<noscript>`, and nothing between the parts of `<head>`: Solid would not find the page of the server again. The console of the development server says so.
- **Its weight is tested in real browsers**: what `/en` loads before anybody touches it stays under 120 kB, without fonts. Menus come with the first sign of use (`useBox`, `whenUsed`), as does the service worker.
- **Nothing loads the page anew while something plays** (`LSN-12`): ask `isPlaying` of `src/lib/playing.ts`. The player says there whether it plays.
- **Colours written out** outside the kit (`plain.ts`, the manifest, `theme-color`, `favicon.svg`) are compared with `tokens.css` by a test. After a change of `favicon.svg`: `bun --bun tools/icons.ts`.
- The API gives an account without a chosen language `en`. So the page to sign up has to send `ui_language`, or a new device would lead its owner from `/fa` to `/en`.
- `src/sw.ts` keeps the files of the app and the offline page, and nothing else. `src/server/stand-in` goes when the catalog is there.

## Forms

- `Form`, `Field` and `SubmitButton` from `@qp/ui/form`, with `record`. `Field` takes `defaultValue`, never `value`. A search or filter outside a form has `autocomplete="off"`;
  only signing in and up let the browser fill in.
- A note is `Note` from `@qp/ui/feedback`, never a line by hand. Which message when: `docs/DESIGN.md` 8.

## Text and direction

- **Text goes through `t()`**, with keys in `*.en.ts` and the same keys in each language. The lint rule follows a constant only within its file, so an exported table of labels
  holds keys, not words. Numbers, dates and plurals come from `createFormatters`; "2:255" goes through
  `localDigits`, or it has Latin digits in a Persian page.
- **Languages change while the page is open.** Read words where they are shown (in JSX, a memo, a getter), do not take them once.
- **Start and end, never left and right** (`LOC-3`): `ms-`, `pe-`, `start-`, `text-start`. `<html>` has `lang` and `dir={directionOf(locale)}`, and `UiProvider` the same `locale`, because
  Kobalte takes the direction from there. What may run the other way stands in `<bdi>`; text in another language has its `lang`.
- **A verse is shown as it came** (`CMP-6`): the class `verse`, `lang="ar"`, one element, not cut or changed. A translation is `meaning` with its own `lang` and `dir`, and the
  translator's name directly under it (`CMP-7`).

## Where things are

- An area is `src/modules/<module>/<area>/`. It imports from itself, `~/lib` and `~/components`, never from another area.
- What every page loads is small: routes, menu entries and their names. The texts of a page are in its own `messages.en.ts`.

## Checks

- `bun run typecheck`, `lint` and `test` in the workspace you touched. `test` of the web app also builds it, once more with pages that ask the API,
  and asks the server and real browsers (`e2e/`; how to get them: `docs/RUNNING.md`). Lint has no warnings: a finding is an error, or the rule is off.
- Test what a person sees and does, by role and name. A test that never failed proves nothing: break the code once.
- Look at a screen on a phone and a desktop width, light and dark, with the keyboard, and in Persian.
