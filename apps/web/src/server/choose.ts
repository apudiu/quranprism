// Inside the page of an address without a language: leads on to the one in a language.
import { choose, chosenLanguage } from "~/lib/i18n/languages";
import { inLanguage } from "~/lib/paths";

const { pathname, search, hash } = location;
const language = choose(chosenLanguage(), navigator.languages);
location.replace(inLanguage(language, pathname) + search + hash);
