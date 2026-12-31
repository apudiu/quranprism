# W3a: review

Of `1821cf9`, against the real API with Mailpit, in Chrome (desktop) and WebKit (iPhone 14). **Merge once 1 to 3 are fixed**; each is small.

## Serious
1. **Chrome keeps the whole link, token included, on its history page.** `apps/web/src/server/choose.ts:14`. After `/verify-email?token=…`, `chrome://history` lists that address beside
   `/en/verify-email`. The cause is `history.replaceState` before `location.replace`: Chrome then takes the first address for a page of its own. With `location.replace` alone, or a 303 of the
   server, it is a step on the way and is not shown (tried side by side, read from the history file). Without line 14 all tests of the built app still pass. The price: when the next page
   cannot be had, the token stays in the address bar. WebKit's history was not looked at.
2. **An address with capitals goes past every rule for pages of an account.** `apps/web/src/lib/account-pages.ts:11-17`. The router takes `/en/Verify-Email?token=…`, the lists do not: the token stays
   in the address and is in the HTML, with `Cache-Control: public` and `CDN-Cache-Control: public, max-age=60`. `/en/Settings` and `/en/Sign-In` are public in the same way, `/Settings` also without
   `noindex`. One place could settle it: `straight()` in `server/addresses.ts`.
3. **The token outlives its page.** `apps/web/src/modules/account/links/use-link.ts:52` drops it only when the router leaves. After Back, or another address typed into the tab, it is still in the session
   storage. Seen: a link opened and not used, then a new account made in that tab: instead of "we sent you an email" it was asked to confirm the stranger's address. `/en/reset-password` offers a new password for
   the account of the last link. A link without a token (`?token=`) shows the one before it (`choose.ts:15`). A load of any other page, and a link without a token, should drop it.

## Small
4. `/verify-email%3Ftoken=…` (encoded twice), `;token=` and `&token=` lead to "Not found", with the token in the address and the HTML, kept by the CDN for a minute, and no way on.
5. `/en/verify-email#token=…`, with a language, keeps the token in the address, also without a connection, and the page says "Look in your email". Our mails write no such link: `middleware.ts:162`.
6. `?…&amp;token=…` loses the token, and a space at its end makes a good link a dead one. `mail-token.ts:16`.
7. After ten wrong passwords for one address the form is closed for every address, until the page is loaded again. `SignInPage.tsx:72`. On a family's device somebody else cannot sign in.
8. When the scripts of the app do not come, the page of a link shows its heading and grey lines for ever. Loading it again helps.
9. "Change" beside a long address drops to its own line on the phone too, and at 320 px beside a longer name; there it stands 10 px further in than the text. `AccountDetails.tsx:79`.
10. Weight: 112.8 kB in Chrome, 112.7 in WebKit; the report says 112.0 for Chrome.

## Seen to be right
- The three links as mailed: token in one request only, in no `Referer`, log, HTML, cache or second tab; kept over a reload, gone after use and refusal; opening changes nothing; a double press sends once.
- Way back: 31 addresses in both browsers, none led out, ran a script or went round in circles.
- Ten tabs whose token ends at once: 1 refresh, 10 saved, none loaded anew. Refresh without a network keeps the session; a 401 ends it in all ten. A late refresh after signing out leaves no cookie. Signing out leaves the
  language on the device and nothing else. Another person: every tab changes over, nothing of the first is left; Back after signing out shows nothing.
- A guest, new or signed out, asks for no session. An element that plays goes on through signing in, out, everywhere, the language and a failed refresh, and ends when somebody else signs in.
- Wrong password and unknown address read alike and lock alike; reset and sending again say nothing. Disabled is told only with the right password. A new password by link lifts the lock and ends all sessions.
- Forms: Enter before the app is there sends nothing and leaves the address alone; Enter three times makes one account; a lost answer keeps what was typed; Persian over 72 bytes and seven Chinese letters are caught;
  focus goes to the first error, which is read out; the whole sign-up by keyboard.
- 22 states in five languages, phone and desktop by day; 11 of them on the phone by night, at 320 px and at 200%. All were measured, about half looked at: nothing cut off or in the wrong language, right to left is right.
- Tests: client 44, app 97, kit 1067, admin 209, web 307, built app 80.

## Faults
45 put in one at a time and taken back, 39 noticed. Not noticed: `replaceState` gone (see 1); the worker shows the offline page over a token (`sw.ts:32`); consent sent as given whatever the box says
(`SignUpPage.tsx`, the box is required all the same); after a new password the open session is not asked about (`ResetPasswordPage.tsx:24`); passwords from right to left (`PasswordInput.tsx`);
no pause after sending again (`SendAgain.tsx:40`). As built, all but the last two were seen to work in the browser; those two need a test most.

## Not checked
Password managers, screen readers, Firefox, a real iPhone; the admin app by eye (only its tests); the wording by people who speak the languages; the desktop by night.
