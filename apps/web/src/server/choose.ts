// Inside the small page before the app: leads on to the page in a language.
import { addressOf } from "~/lib/addresses";
import { choose, chosenLanguage } from "~/lib/i18n/languages";
import { dropToken, keepToken, tokenIn } from "~/lib/mail-token";
import { inLanguage } from "~/lib/paths";

const { language, path, kind } = addressOf(location.pathname);
const isLink = kind === "link";
if (isLink) {
  const token = tokenIn(location);
  if (token) keepToken(path, token);
  // Not the one of the link before.
  else dropToken();
}
const next =
  inLanguage(language ?? choose(chosenLanguage(), navigator.languages), path) +
  (isLink ? "" : location.search + location.hash);
// Somebody pressed Stop: this page stays, and its address is to hold no token either.
if (isLink) {
  window.navigation?.addEventListener("navigateerror", () => history.replaceState(null, "", next));
}
// Nothing but this takes the token out of the address. history.replaceState before it would make this
// address a visit of its own, and Chrome would show it in its history, token and all; so it is only a
// step on the way. When the next page cannot be had, the browser says so at the next address.
location.replace(next);
