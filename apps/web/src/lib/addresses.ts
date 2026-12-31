/**
 * What kind of page an address is, decided here alone: the server, its headers, the service worker, the
 * small scripts inside a page and the app all ask this file. Where they judged by themselves, a capital
 * letter was enough to make a page of an account one that the CDN keeps.
 *
 * Without Solid and the texts: the scripts inside a page use it too.
 */
import { LANGUAGES, type Language } from "~/lib/i18n/languages";
import { inLanguage } from "~/lib/paths";

/**
 * public: the same for everybody, and may be kept on the way. account: for one person alone. entry: the
 * way into an account; nobody is led back to one after signing in. link: where a link in our mails
 * leads (apps/api, modules/auth/mails.go), with a token. unknown: whatever is not in the list.
 */
export type Kind = "public" | "account" | "entry" | "link" | "unknown";

/**
 * A page that is missing here is kept by nobody, which is the safe side: addresses.test.ts asks for a
 * word about each.
 */
const PAGES = new Map<string, Kind>([
  ["/", "public"],
  ["/search", "public"],
  ["/settings", "account"],
  ["/sign-in", "entry"],
  ["/sign-up", "entry"],
  ["/forgot-password", "entry"],
  ["/verify-email", "link"],
  ["/reset-password", "link"],
  ["/confirm-email-change", "link"],
]);

/** How others write our languages in an address. */
const ALIASES = new Map<string, Language>([
  ["zh", "zh-Hans"],
  ["zh-cn", "zh-Hans"],
  ["zh-sg", "zh-Hans"],
  ["zh-hans-cn", "zh-Hans"],
]);

/**
 * "%3F" as "?", also when a mail program wrote it so twice ("%253F"). The letters of an address of
 * ours are all plain ones, so the others stay as they are, and nothing can be broken enough to throw.
 */
export function readable(text: string): string {
  let now = text;
  for (let times = 0; times < 3; times++) {
    now = now.replace(/%([0-7][\da-f])/gi, (_, code: string) =>
      String.fromCharCode(Number.parseInt(code, 16)),
    );
  }
  return now;
}

const partsOf = (path: string): string[] => path.split(/[/\\]+/).filter(Boolean);

export interface Address {
  /** The one that it names, also when it is written in another way. */
  language: Language | undefined;
  /** Without the language, as we write it: "/verify-email" also for "/EN/Verify%2DEmail/". */
  path: string;
  kind: Kind;
  /** Something hangs on the name of the page, as in "/verify-email%3Ftoken=…": no page has it. */
  isMangled: boolean;
}

/**
 * An address as the router compares them, or a little more generously: capital letters, signs written
 * as numbers and slashes too many make no other page.
 */
export function addressOf(pathname: string): Address {
  const parts = partsOf(pathname);
  const first = readable(parts[0] ?? "").toLowerCase();
  const language = LANGUAGES.find((one) => one.toLowerCase() === first) ?? ALIASES.get(first);
  if (language) parts.shift();
  const path = `/${parts.join("/")}`;
  const name = `/${partsOf(readable(path)).join("/")}`.toLowerCase();
  const kind = PAGES.get(name);
  if (kind) return { language, path: name, kind, isMangled: false };
  for (const [page, one] of PAGES) {
    if (one === "link" && name.startsWith(page) && !/[\w-]/.test(name[page.length]!)) {
      return { language, path: page, kind: "link", isMangled: true };
    }
  }
  return { language, path, kind: "unknown", isMangled: false };
}

const kindOf = (pathname: string): Kind => addressOf(pathname).kind;

/** Whether nobody is led back there after signing in. */
export const isEntry = (pathname: string): boolean => /entry|link/.test(kindOf(pathname));

export const isAccountPage = (pathname: string): boolean =>
  isEntry(pathname) || kindOf(pathname) === "account";

/**
 * The one way to write an address, or undefined when it is written so: one page with two addresses
 * is two pages for a search engine. The language and the page in our spelling, no slash at the end and
 * no two in a row. Never "//evil.example", which a browser takes for another host.
 */
export function straight(pathname: string): string | undefined {
  const { language, path } = addressOf(pathname);
  const right = language ? inLanguage(language, path) : path;
  return right === pathname ? undefined : right;
}
