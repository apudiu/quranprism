# F-kit: report

Branch `work/t-004-kit`; head before this report `ba18056`. All six slices are done. Types, lint and tests pass in `packages/ui` (1141 tests) and `packages/api-client` (25).

**Done**
1. Client: `ApiError.fields` as `{field, message}`, `retryAfter` in seconds. Added on request (`ba18056`): when a refresh brings another person's token, nothing is sent again, the token goes, `onSignedOut` runs.
2. Lint for our client from `openapi.json`: a GET only in `queryFn`, the rest in `mutationFn`, `/preview` and `/verify` in both. New: `qp/logical-sides` (no left and right).
3. Words of the old trade are out, also its icons.
4. `docs/DESIGN.md` (locked, 16 sections), `docs/DESIGN-RESEARCH.md`. The parts turn with the direction (`rtl.test.tsx`). Fonts: Vazirmatn (Persian), Amiri Quran (verses; has all 70 characters of the Tanzil text). Classes `verse`, `meaning`, `added-words`.
5. Palettes `green` (standard), `indigo`, `plum`: `showPalette`, `PALETTES` from `@qp/ui/palettes`. The contrast test runs over all, light and dark.
6. `apps/web/AGENTS.md` (4,957 characters), `CLAUDE.md` links to it.

**Different from the brief:** the lint rule `public-saves` is gone (no use with our client). Rules for boards went; "putting things in order" for playlists came. A test of two clashing edits failed now and then: it did not know the list that replaces a `<select>`. Mended.

**Settled, for the owner to look at** (question: answer, why)
- Palettes: indigo and plum; calm, and not the usual gold and green.
- Size of the verse: 28/34 px, line height 2.5, translation 18/20. No source has numbers; with less height a pause mark touches the line above.
- Text sizes: 100 to 200 %, Arabic and translation together (WCAG 1.4.4, `LSN-14`).
- Player in Persian: the seek bar turns round (`localization.md`), previous, play and next do not. Decided after the review.
- What is being read: a tint and a speaker sign, no word-by-word marking; the rest stays readable.
- Transliteration without marks ("Al-Fatihah"): it is what people type.
- Surahs: one list with lines, no pictures of reciters, no counts (`listening.md` forbids rankings).
- Dates and times: 12 hours only in English; dates that are read follow the language, date fields are Gregorian; weeks begin on Sunday.

**Not checked:** browsers other than Chrome (test page: both directions, wide and phone, light and dark, palettes), a screen reader, a real phone. Sections 14 to 16 describe a player that does not exist yet.

**What the next slices have to know**
- `<html lang dir={directionOf(locale)}>` and `UiProvider locale` go together: Kobalte takes the direction from `locale`. `/design` has to switch both.
- Tokens in tests need a payload with `sub`; one that cannot be read counts as somebody else.
- Chinese has no font in the kit: the web app adds Noto Sans SC in slices. It also sets `--reading-scale` and `--tab-bar-height` (tabs and player).
- The API has to expose `Retry-After` in CORS. When last run, lint failed in `apps/web` and `apps/admin` (words without `t()`, `env.d.ts`, `fetchQuery`); left to those lanes.
- `docs/.nav.yml` lacks `DESIGN-RESEARCH.md`; `docs/RUNNING.md`, which `AGENTS.md` names, is not on this branch.
- After the review: `StatusMark` is gone; digits follow the language in every field; `configure` is for `src/lib` alone, and `qp/own-look` refuses colours, sizes and times of a screen's own; a refresh without an answer throws status 0, `NO_ANSWER`.
