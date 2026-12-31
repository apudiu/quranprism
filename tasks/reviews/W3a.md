# W3a: report

Branch `work/t-004-account`; code head `078f104`, based on `edc57ca`. Signing up, in and out, the three links of mails, a forgotten password and the settings are there, in five languages. `apps/api` is unchanged.

**Done**
1. Session: only a device with the mark `qp.web.signed-in` (a random value) asks for one, so a guest causes no request to `/v1`. The tabs share one refresh (Web Locks, and the new token from memory to memory).
2. Mail links: a small page of the server takes the token out of the address before the app loads. It then lies in this tab alone until it is used, refused or its page is left. Opening a link changes nothing. The pages are `private, no-store` and `noindex`.
3. Pages in `modules/account/{entry,links,settings}`, shared parts in `components/account`. `NeedsConfirmed` is for every page that waits for a confirmed address; the frame mentions it once after each sign-in.
4. Shared code: `isForGuests` and `isRepeatable` in `useApiMutation`; `share` and `takeAccessToken` in the client; a box no longer puts the focus into a hidden field; passwords run from left to right.
- Checks on this code: types, lint, web 307 tests and 80 in the server and browser run, `packages/app` 97, client 44, kit and admin all pass. `/en` weighs 112.0 kB in Chrome and 112.7 in WebKit (113.4 and 114.1 before), because the frame is one file now.
- Real API with Mailpit: the whole way in English in Chrome (the sign-up form by keyboard alone) and in Persian in WebKit as an iPhone; a link used twice, too late, and in another browser; five tabs in both browsers, opened together five times without losing the session; another person signing in.
- Broken on purpose: 35 rules, all noticed. The real API found one fault that the tests had not: a link used on another device was called dead although the address was confirmed.
- One test failed once in WebKit while the machine was busy: the Chinese font (S56). It passed alone and in the last full run.

**Different from the brief**
- "Used", "too old" and "unknown" share one sentence, because the API answers `invalid_token` for all three. Whoever is confirmed already is told that all is well.
- There is one box for consent, because the API has one field for terms, privacy and age (S13).

**Settled** (question: answer, why)
- After signing up: signed in at once, with the password just typed. Otherwise a wrong address could not be put right.
- Where "we sent you an email" stands: at `/verify-email` without a token, so that it can be loaded again.
- Sending again: after 60 seconds, or as long as the API says.
- Staff who signed in on the admin app only: sign in here too. Without the mark nobody is asked about.
- Settings for a guest: the language, and a way to sign in.
- What an account is good for: lists only pages that exist, today just language and settings.

**Not checked**
- Real password managers, screen readers, Firefox, a real iPhone. The dark theme, and French, Chinese and Bangla in a browser. The texts by people who speak the languages.

**Before going live**
- The box names terms and a privacy policy that nobody can read yet: `/terms` and `/privacy` are not built. The links beside it appear by themselves once they are.

**Proposals for the API**
- Write `#token=` in mails: what stands behind `#` reaches no server or CDN log. The web app takes both.
- Tell `token_used` from `token_expired`. Send the links of a pending change of address again without the password.
- Signing up says that an address has an account (S29). Answering alike and mailing the owner would close that.

**The next slice has to know**
- W3b: new sections go into `SettingsPage`. A new page of an account goes into `lib/account-pages.ts`. The rest is in `apps/web/AGENTS.md`, "The web app".
- `tools/big-work/heavy.sh` did not find WebKit here and left its tests out; run `bun run test` without it.
- My stack, volumes, programs and scratch are gone. Three pictures stay in `scratch/w3a`: `signup-phone-fa.png`, `dead-phone-fa.png`, `settings-desktop.png`.
