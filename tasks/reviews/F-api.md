# F-api: report

Branch `work/t-004-api`; head before this report `e99ee6c`. All five slices and the additions asked for on the way are done. Lint, unit and integration tests, and `make drift` pass.

**Done**
1. The API as it was held up. Mended: one JSON log in production, secrets removed by name (`PRV-10`).
2. Sign-in (`64fb04b`): rotation with families, lockout, disabled accounts, change of address, UI language, consents, sign-out everywhere, permissions in `/v1/me`, audit log. 26 rules were broken on purpose, and a test noticed each (two only after the tests were made stricter). Also closed: a client that stops sending could keep a stolen token's family alive.
3. `apps/api/AGENTS.md` (5,512 characters). 4. `MEMORY.md` with 16 facts. 5. RUNNING, README, architecture, schema, ADR 0003 and 0004, CI, Renovate.
- Additions: `Retry-After` on every 429 and 503, seen through CORS · two tabs refreshing at once · lines for `packages/start`, and `check-catalog.ts` now checks both web images · **`e99ee6c`: `group_id` on `/v1/admin/users`; `subject_name` and `changes.group_name` in the audit log**, null when gone, one query for the page.

**Needs somebody**
- **`apps/web` does not build once `packages/ui` of the kit lane is in** (still so at 4e94488): `App.tsx` and `[...404].tsx` import `Button` from `@qp/ui`, now in `@qp/ui/foundation`. The admin app missed the icon `DoorOpen` at 84cb0a7; it no longer uses it at 4e94488, which I did not build. With both patched in a throwaway copy of 84cb0a7 and this branch (before `e99ee6c`), both web images and the whole stack ran: sign-up, mail, grant, audit log, lockout.
- `closeBundle` in `packages/start/src/vite.ts` also runs after a failed build and hides the real error behind "index.html not found".
- `bun run lint` fails while the catalog has `playwright-core`, which nobody uses yet.
- A comment in `apps/api/migrations/20260528120100_create_acl_tables.sql` names another repository of the owner. Left alone, because applied migrations are not edited; the owner decides.
- Gotchas in `tasks/progress.md` can go: what is still true is in `memory/`.

**Different from the brief:** the CI also builds the production images, on pull requests and `main`.

**Settled** (question: answer, why)
- Unconfirmed account: may sign in, saves nothing (`ACC-2`). Password: 8 characters to 72 bytes (`ACC-4`, S1).
- Lockout: ten failures in a row, 15 minutes from the last, unknown addresses alike, so that nobody learns who has an account. A reset by mail ends it.
- Old refresh token: answered for 30 seconds (two tabs, lost answer), later the family ends. Usual practice.
- Disabling: new permission `user:disable`; the last administrator is protected. Told only to who knows the password.
- New address: needs the password and both links within 24 hours; a new password ends it.
- Sign-up says when an address is taken, since the form is useless otherwise; reset and resend never do.
- One box for terms, privacy and 16 years, stored as three consents with version `2026-12-31` (`PRV-18`).
- No IP address in sessions or attempts (`PRV-16`). Limits per address are generous, because many people share one.
- Wrong current password: 422, since a 401 makes the client refresh and repeat. UI languages: en, fr, zh-Hans, fa, bn.

**Not checked:** the CI on GitHub (only `actionlint`), Renovate (only its schema), `make check` for the web part, `make docs`, real mail, production JSON of fx by eye.

**What the next slices have to know**
- Web needs `/verify-email`, `/reset-password` and `/confirm-email-change`, each with `?token=`. A foreign avatar picture would break `PRV-24`; do not show it.
- Not built: jobs that delete old attempts, sessions and tokens; ending sessions on `DELETE /v1/me`; mails in other languages (`LOC-9`); the choice about listening data (`PRV-19`).
- A merge with other migrations: `memory/migrations-after-a-merge.md`. After it, `make seed` for `user:disable`.
