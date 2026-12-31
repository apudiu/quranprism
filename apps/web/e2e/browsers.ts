// Real browsers for the tests: Chrome as on a desktop, and WebKit as on an iPhone.
//   bun --bun playwright-core install --with-deps chromium webkit
// A machine without one leaves out its tests, and says so. CI has to have both.
import { existsSync } from "node:fs";

import {
  chromium,
  devices,
  webkit,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "playwright-core";

interface Kind {
  name: string;
  /** With the fonts of this machine, or with those that a fontconfig file names. */
  open: (fonts?: string) => Promise<Browser>;
  is: BrowserContextOptions;
}
const envWith = (fonts?: string): Record<string, string> => ({
  ...(process.env as Record<string, string>),
  ...(fonts && { FONTCONFIG_FILE: fonts }),
});
const installed = (path: string): boolean => existsSync(path);

const KINDS: (Kind | string)[] = [
  installed(chromium.executablePath())
    ? {
        name: "Chrome",
        open: (fonts) => chromium.launch({ env: envWith(fonts) }),
        is: { viewport: { width: 1280, height: 800 } },
      }
    : installed("/usr/bin/google-chrome")
      ? {
          name: "Chrome",
          open: (fonts) => chromium.launch({ channel: "chrome", env: envWith(fonts) }),
          is: { viewport: { width: 1280, height: 800 } },
        }
      : "Chrome",
  installed(webkit.executablePath())
    ? {
        name: "WebKit",
        open: (fonts) => webkit.launch({ env: envWith(fonts) }),
        is: devices["iPhone 14"],
      }
    : "WebKit",
];

const missing = KINDS.filter((one) => typeof one === "string");
if (missing.length > 0) {
  const what = `${missing.join(" and ")} missing: see e2e/browsers.ts.`;
  if (process.env.CI) throw new Error(what);
  console.warn(`\nNOT TESTED in ${what}\n`);
}
export const BROWSERS = KINDS.filter((one) => typeof one !== "string");

const HARMLESS = [
  // Nobody is signed in: the API says so, and the browser writes down each 401.
  /status of 401/,
  /Service Worker registration blocked by Playwright/,
  // A machine with much to do needs its files later than the browser thinks right.
  /was preloaded using link preload but not used/,
];

export interface Visit {
  page: Page;
  /** What the browser complained about. */
  complaints: string[];
  close: () => Promise<void>;
}

/** A new visitor, whom the API does not know. Without the service worker, unless a test is about it. */
export async function visit(
  browser: Browser,
  is: BrowserContextOptions,
  options: BrowserContextOptions = {},
): Promise<Visit> {
  const context = await browser.newContext({ serviceWorkers: "block", ...is, ...options });
  // Sooner than the test, which would only say that it took too long.
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  const complaints: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (!["error", "warning"].includes(message.type())) return;
    if (!HARMLESS.some((one) => one.test(text))) complaints.push(text);
  });
  page.on("pageerror", (error) => complaints.push(String(error)));
  await context.route("**/v1/**", (route) =>
    route.fulfill({ status: 401, json: { code: "not_authenticated" } }),
  );
  return { page, complaints, close: () => context.close() };
}

/** The app has taken the page over, and nothing more is on its way. */
export async function isReady(page: Page): Promise<void> {
  await page.locator("[data-player][data-made]").waitFor({ state: "attached" });
  await page.waitForLoadState("networkidle");
}
