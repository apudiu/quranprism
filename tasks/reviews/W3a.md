# W3a: report

Branch `work/t-004-account`; code head `078f104`, based on `edc57ca`. Signing up, in and out, the three links of mails, a forgotten password and the settings are there, in five languages. `apps/api` is unchanged.

**Done**
1. Session: only a device with the mark `qp.web.signed-in` (a random value) asks for one, so a guest causes no request to `/v1`. The tabs share one refresh (Web Locks, and the new token from memory to memory).
2. Mail links: a small page of the server takes the token out of the address before the app loads. It then lies in this tab alone until it is used, refused or its page is left. Opening a link changes nothing. The pages are `private, no-store` and `noindex`.
3. Pages in `modules/account/{entry,links,settings}`, shared parts in `components/account`. `NeedsConfirmed` is for every page that waits for a confirmed address; the frame mentions it once after each sign-in.
4. Shared code: `isForGuests` and `isRepeatable` in `useApiMutation`; `share` and `takeAccessToken` in the client; a box no longer puts the focus into a hidden field; passwords run from left to right.
- Checks on this code: types, lint, web 307 tests and 80 in the server and browser run, `packages/app` 97, client 44, kit and admin all pass. `/en` weighs 112.8 kB in Chrome and 112.7 in WebKit. (112.0, which stood here, was measured without one small file of 0.9 kB that comes when the browser is idle.)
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
- W3b: new sections go into `SettingsPage`. Every new page goes into the list of `lib/addresses.ts`. The rest is in `apps/web/AGENTS.md`, "The web app".
- `tools/big-work/heavy.sh` did not find WebKit here and left its tests out; run `bun run test` without it.
- My stack, volumes, programs and scratch are gone. Three pictures stay in `scratch/w3a`: `signup-phone-fa.png`, `dead-phone-fa.png`, `settings-desktop.png`.

## After the review

All ten findings of `W3a-review.md` are mended, and `work/v1` is merged in.

1. **History.** The token leaves by `location.replace` alone. `chrome://history` shows `/en/verify-email` and no token, for all three links, with `?` and `#`, with and without a language. Chrome's file on the disk still holds the first address as a step on the way.
   When the next page fails, the error stands at the clean address, but the history then shows the first one. After Stop, Chrome cleans the address too; WebKit does not. While the next page is on its way the token is still in the address bar: a clean history and a clean address at that moment cannot be had together.
2. **Kinds of pages.** `addressOf` in `lib/addresses.ts` alone decides, and reads capital letters, slashes and letters written as numbers. What is not in its list is `private, no-store`, so pages that do not exist are no longer kept by the CDN either. A test asks for a word about every page that is built. It also found that `/constructor` was taken for an address with a language.
3. **Life of a token.** A reload keeps it. Back, Forward, another address, the same address typed anew, another kind of link, a link without a token, signing in and use end it. While the app has never read it, as without a connection, the same address may be tried again.
4. **Changed links** (4 to 6): `%3Ftoken=`, `%253F`, `;`, `&`, `&amp;`, capital letters and blanks all work; without a readable token they lead to where a new one can be had.
5. **The rest.** The lock belongs to the address that was typed; too many tries from one network still close the form for all. After 8 seconds without the app a page of a link says so and offers a reload. "Change" stays beside its value at 320, 390 and 1280 px in all five languages, and long addresses break.

- Seen in the browser: a password in Persian runs from left to right and begins at the right edge, in Chrome and WebKit; after sending again the button waits 60 seconds.
- Real API, Chrome and WebKit: a stranger's link opened and left, then somebody else signing up in that tab, is asked about nothing; the three links, also changed as mail programs do; ten wrong passwords for one address and then another one signing in.
- Broken on purpose: 24 places, all noticed in the end. Two tests had to be sharper first.
- Weight: `/en` is 113.7 kB in Chrome and 113.6 in WebKit, 0.9 more than before the fixes: the script inside each page now looks after the token.
- Not checked: the history of Safari, and a phone that puts a tab away and brings it back.
- Settled (S84): one sentence for a used, an old and an unknown link. `#token=` in mails comes with a later slice of the API; both forms work.
