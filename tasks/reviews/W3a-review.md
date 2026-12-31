# W3a: review

Of `1821cf9`, against the real API with Mailpit, in Chrome (desktop) and WebKit (iPhone 14). Being written.

## Serious
1. **Chrome keeps the whole link, token included, on its history page.** `apps/web/src/server/choose.ts:14`. After `/verify-email?token=…` the page `chrome://history`
   lists that address beside `/en/verify-email`. The cause is `history.replaceState` before `location.replace`: Chrome then takes the first address for a page of its own. With
   `location.replace` alone, or a 303 of the server, it counts as a step on the way and is not shown (tried side by side, read from the history file).
2. **An address with capitals goes past every rule for pages of an account.** `apps/web/src/lib/account-pages.ts:11-17`. The router takes `/en/Verify-Email?token=…`, the lists do not:
   the page of the app comes with the token in the address and in the HTML, `Cache-Control: public` and `CDN-Cache-Control: public, max-age=60`. `/en/Settings` and `/en/Sign-In` are public in the same way.
3. **The token outlives its page.** `apps/web/src/modules/account/links/use-link.ts:61`. It is dropped only when the router leaves the page. After Back, or another address typed into the tab, it is still
   in the session storage, and `/en/reset-password` in that tab then offers a new password for that account. A link without a token (`?token=`) shows the one before it.
