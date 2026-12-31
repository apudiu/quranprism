// Inside the small page before the app: leads on to the page in a language.
import { isMailLink } from "~/lib/account-pages";
import { choose, chosenLanguage } from "~/lib/i18n/languages";
import { keepToken, tokenIn } from "~/lib/mail-token";
import { inLanguage, languageOf, withoutLanguage } from "~/lib/paths";

const { pathname, search, hash } = location;
const language = languageOf(pathname) ?? choose(chosenLanguage(), navigator.languages);
const path = withoutLanguage(pathname);
const isLink = isMailLink(path);
if (isLink) {
  const token = tokenIn(search, hash);
  // Also when the page that comes next cannot be had: this one stands in the history then.
  history.replaceState(null, "", pathname);
  if (token) keepToken(path, token);
}
location.replace(inLanguage(language, path) + (isLink ? "" : search + hash));
