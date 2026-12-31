// Without Solid and the texts: the small script that leads on from a link in a mail uses this too.
import { withoutLanguage } from "~/lib/paths";

/** Where the links in our mails lead (apps/api, modules/auth/mails.go). Each comes with a token. */
const MAIL_LINKS = ["/verify-email", "/reset-password", "/confirm-email-change"];

/** The way into an account. Nobody is led back to one of these after signing in. */
const ENTRIES = ["/sign-in", "/sign-up", "/forgot-password", ...MAIL_LINKS];

/** Whether a link of ours in a mail leads there, with or without a language. */
export const isMailLink = (path: string): boolean => MAIL_LINKS.includes(withoutLanguage(path));

export const isEntry = (path: string): boolean => ENTRIES.includes(withoutLanguage(path));

/** For one person alone: kept by nobody on the way, and in no search engine. */
export const isAccountPage = (path: string): boolean =>
  isEntry(path) || withoutLanguage(path) === "/settings";
