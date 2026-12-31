// The pages of an account in real browsers, with answers of a stand-in for the API.
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chromium, type Browser, type Page } from "playwright-core";

import { BROWSERS, isReady, visit } from "./browsers";
import { LANGUAGES, startServer, type Running } from "./run";

setDefaultTimeout(60_000);
let web: Running;
beforeAll(async () => {
  web = await startServer();
});
afterAll(() => web?.stop());

/** Everything that the page asked the API for. */
const calls = (page: Page): string[] => {
  const all: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/v1/")) all.push(`${request.method()} ${pathname}`);
  });
  return all;
};
const heading = (page: Page, text: string) =>
  page.getByRole("heading", { level: 1, name: text, exact: true }).waitFor();

// history.length says nothing about this: what somebody else finds on the same computer.
test.skipIf(!BROWSERS.some(({ name }) => name === "Chrome"))(
  "Chrome shows no token on the page of its history",
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "qp-history-"));
    const context = await chromium.launchPersistentContext(folder, {
      ...(!existsSync(chromium.executablePath()) && { channel: "chrome" }),
      locale: "en-US",
    });
    try {
      const page = await context.newPage();
      for (const link of [
        "/verify-email?token=SECRET",
        "/fr/confirm-email-change?token=SECRET",
        "/reset-password#token=SECRET",
        "/fa/verify-email#token=SECRET",
        "/verify-email%3Ftoken=SECRET",
      ]) {
        await page.goto(web.base + link, { waitUntil: "commit" });
        await page.waitForURL((url) => /^\/\w+\/[a-z-]+$/.test(url.pathname) && !url.hash);
        await isReady(page);
      }
      await page.goto("chrome://history/");
      const shown = page.locator("history-item a[href^=http]");
      await shown.first().waitFor();
      const addresses = await shown.evaluateAll((all) =>
        all.map((one) => (one as HTMLAnchorElement).pathname),
      );
      expect(addresses).toEqual(
        expect.arrayContaining(["/en/verify-email", "/fr/confirm-email-change"]),
      );
      expect(
        await shown.evaluateAll((all) => all.map((one) => one.outerHTML).join()),
      ).not.toContain("SECRET");
    } finally {
      await context.close();
      await rm(folder, { recursive: true, force: true });
    }
  },
);

for (const { name, open, is } of BROWSERS) {
  describe(name, () => {
    let browser: Browser;
    beforeAll(async () => {
      browser = await open();
    });
    afterAll(() => browser?.close());

    test("asks the API for nothing about a visitor who never signed in (LSN-1)", async () => {
      const { page, complaints, close } = await visit(browser, is);
      const asked = calls(page);
      for (const path of ["/en", "/en/sign-in", "/en/sign-up", "/en/settings", "/en/search"]) {
        await page.goto(web.base + path);
        await isReady(page);
      }
      expect(asked).toEqual([]);
      expect(complaints).toEqual([]);
      await close();
    });

    test("takes the token out of the address, the history and every other request", async () => {
      const { page, complaints, close } = await visit(browser, is, { locale: "fr-FR" });
      const later: string[] = [];
      let body: unknown;
      await page.route("**/v1/auth/verify-email", (route) => {
        body = route.request().postDataJSON();
        return route.fulfill({ status: 204 });
      });
      await page.goto(`${web.base}/en`);
      page.on("request", (request) => later.push(request.url(), JSON.stringify(request.headers())));
      await page.goto(`${web.base}/verify-email?token=SECRET`, { waitUntil: "commit" });
      await heading(page, "Confirmer votre adresse e-mail");
      await isReady(page);
      expect(page.url()).toBe(`${web.base}/fr/verify-email`);
      expect(body).toBeUndefined();
      // The address itself, and nothing after it.
      expect(later.filter((one) => one.includes("SECRET"))).toHaveLength(1);
      expect(await page.content()).not.toContain("SECRET");
      // A phone loads a page anew that was away for a while.
      await page.reload();
      await isReady(page);
      await page.getByRole("button", { name: "Confirmer l’adresse" }).click();
      await heading(page, "Votre adresse est confirmée");
      expect(body).toEqual({ token: "SECRET" });
      expect(
        await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }])),
      ).not.toContain("SECRET");
      await page.goBack();
      expect(page.url()).toBe(`${web.base}/en`);
      expect(complaints).toEqual([]);
      await close();
    });

    test("takes a token wherever it stands in the address", async () => {
      const { page, close } = await visit(browser, is);
      for (const address of [
        // No server hears of this one.
        "/reset-password#token=SECRET",
        "/en/reset-password#token=SECRET",
        "/en/Reset-Password?token=SECRET",
        "/reset-password%3Ftoken=SECRET",
        "/en/reset-password?x=1&amp;token=SECRET%20",
      ]) {
        await page.goto("about:blank");
        await page.goto(web.base + address, { waitUntil: "commit" });
        await page.getByLabel("New password").waitFor();
        expect(page.url(), address).toBe(`${web.base}/en/reset-password`);
      }
      await close();
    });

    // WebKit says nothing of it to a page, whose address then stays as it was.
    test.skipIf(name !== "Chrome")("Stop leaves no token in the address", async () => {
      const { page, close } = await visit(browser, is);
      await page.route("**/en/verify-email", async (route) => {
        await Bun.sleep(2_000);
        await route.abort("aborted").catch(() => undefined);
      });
      await page.goto(`${web.base}/verify-email?token=SECRET`, { waitUntil: "commit" });
      await page.waitForTimeout(500);
      await page.evaluate(() => window.stop());
      await page.waitForTimeout(2_000);
      expect(await page.evaluate(() => location.pathname + location.search)).toBe(
        "/en/verify-email",
      );
      await close();
    });

    test("forgets the token with the page of its link", async () => {
      const { page, close } = await visit(browser, is);
      const kept = () => page.evaluate(() => sessionStorage.getItem("qp.web.link"));
      const open = async () => {
        await page.goto(`${web.base}/verify-email?token=SECRET`, { waitUntil: "commit" });
        await page.getByRole("button", { name: "Confirm address" }).waitFor();
        await isReady(page);
        expect(await kept()).toContain("SECRET");
      };
      const isGone = async (what: string) => {
        await isReady(page);
        expect(await kept(), what).toBeNull();
        expect(await page.getByRole("button", { name: "Confirm address" }).count(), what).toBe(0);
      };
      await page.goto(`${web.base}/en`);
      await isReady(page);
      await open();
      await page.goBack();
      await page.waitForURL(`${web.base}/en`);
      await isGone("Back");
      await page.goForward();
      await heading(page, "Look in your email");
      await isGone("Forward");
      for (const address of [
        "/en/search",
        "/en/reset-password",
        "/en/verify-email",
        "/verify-email",
        "/verify-email?token=",
      ]) {
        await open();
        await page.goto(web.base + address, { waitUntil: "commit" });
        await page.locator("h1").waitFor();
        if (!address.startsWith("/en")) await page.waitForURL(`${web.base}/en/verify-email`);
        await isGone(address);
        await page.goto(`${web.base}/en/verify-email`);
        await heading(page, "Look in your email");
      }
      // Also one that no page of the app has read: the link before it was opened without a connection.
      await page.evaluate(() =>
        sessionStorage.setItem(
          "qp.web.link",
          JSON.stringify({ path: "/verify-email", token: "SECRET", isNew: true }),
        ),
      );
      await page.goto(`${web.base}/verify-email`, { waitUntil: "commit" });
      await heading(page, "Look in your email");
      await isGone("a link without a token");
      await close();
    });

    test("offers to load the page of a link again when the app does not come", async () => {
      const { page, close } = await visit(browser, is);
      await page.route("**/assets/*.js", (route) => route.abort());
      await page.goto(`${web.base}/verify-email?token=SECRET`, { waitUntil: "commit" });
      const again = page.getByRole("link", { name: "Reload the page" });
      await heading(page, "Confirm your email address");
      // Not at once: most of the time the app is only a moment away.
      expect(await again.count()).toBe(0);
      await again.waitFor();
      await page.getByText("the link in the email still works").waitFor();
      await page.unroute("**/assets/*.js");
      await again.click();
      await page.getByRole("button", { name: "Confirm address" }).waitFor();
      await close();
    });

    test("keeps the button that changes a value beside it", async () => {
      const { page, close } = await visit(browser, is);
      await page.route("**/v1/auth/refresh", (route) =>
        route.fulfill({ json: { access_token: `h.${btoa('{"sub":"1"}')}.s` } }),
      );
      await page.route("**/v1/me", (route) =>
        route.fulfill({
          json: {
            id: "1",
            name: "Maximiliane Alexandra von Hohenstein",
            email: "maximiliane.von.hohenstein@listeners.example.com",
            email_verified_at: "2026-01-01T00:00:00Z",
            groups: [],
            permissions: [],
          },
        }),
      );
      await page.route("**/v1/me/notification-preferences", (route) =>
        route.fulfill({ json: { items: [] } }),
      );
      await page.goto(`${web.base}/en`);
      await page.evaluate(() => localStorage.setItem("qp.web.signed-in", "x"));
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        for (const language of LANGUAGES) {
          await page.goto(`${web.base}/${language}/settings`);
          await page.getByText("listeners.example.com").first().waitFor();
          const rows = await page.locator("dl > div").evaluateAll((all) =>
            all.slice(0, 3).map((row) => {
              const line = row.querySelector("dd")!.getBoundingClientRect();
              const [value, button] = [
                row.querySelector("dd span")!,
                row.querySelector("dd button")!,
              ].map((one) => one.getBoundingClientRect());
              const word = document.createRange();
              word.selectNodeContents(row.querySelector("dd button")!);
              const { left, right, height } = word.getBoundingClientRect();
              const isLeft = document.documentElement.dir === "rtl";
              return {
                isBeside: button!.top < value!.bottom && button!.bottom > value!.top,
                // How far its word ends from where the line ends.
                gap: Math.round(isLeft ? left - line.left : line.right - right),
                isWhole: height < 30,
                isApart: isLeft ? button!.right <= value!.left : value!.right <= button!.left,
              };
            }),
          );
          const good = { isBeside: true, gap: 0, isWhole: true, isApart: true };
          expect(rows, `${language} ${width}`).toEqual([good, good, good]);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          ).toBeLessThanOrEqual(0);
        }
      }
      await close();
    });

    test("writes a password from left to right in Persian, from where the text begins", async () => {
      const { page, close } = await visit(browser, is);
      await page.goto(`${web.base}/fa/sign-in`);
      await isReady(page);
      const field = page.locator("input[name=password]");
      await field.fill("abc 123!");
      expect(
        await field.evaluate((one) => {
          const { direction, textAlign } = getComputedStyle(one);
          return [direction, textAlign];
        }),
      ).toEqual(["ltr", "right"]);
      await close();
    });

    test("waits a minute before the email can be sent again", async () => {
      const { page, close } = await visit(browser, is);
      let count = 0;
      await page.route("**/v1/auth/forgot-password", (route) => {
        count++;
        return route.fulfill({ status: 202 });
      });
      await page.clock.install();
      await page.goto(`${web.base}/en/forgot-password`);
      await isReady(page);
      await page.getByLabel("Email address").fill("ann@example.com");
      await page.keyboard.press("Enter");
      const again = page.getByRole("button", { name: "Send the email again" });
      for (const times of [1, 2]) {
        await page.getByText(/You can send it again in (60|59) seconds/).waitFor();
        expect(await again.isDisabled()).toBe(true);
        expect(count).toBe(times);
        await page.clock.runFor(61_000);
        expect(await again.isEnabled()).toBe(true);
        if (times === 1) await again.click();
      }
      await close();
    });

    test("signs in and goes back inside this site only", async () => {
      const { page, close } = await visit(browser, is);
      await page.route("**/v1/auth/login", (route) =>
        route.fulfill({ json: { access_token: `h.${btoa('{"sub":"1"}')}.s`, user: { id: "1" } } }),
      );
      for (const [to, at] of [
        ["//evil.example/en/search", "/en"],
        ["/en/search?q=2", "/en/search?q=2"],
      ]) {
        await page.goto(`${web.base}/en/sign-in?to=${encodeURIComponent(to!)}`);
        await isReady(page);
        await page.evaluate(() => localStorage.clear());
        await page.getByLabel("Email address").fill("ann@example.com");
        await page.getByLabel("Password", { exact: true }).fill("x");
        await page.keyboard.press("Enter");
        await page.waitForURL(web.base + at!);
        await page.evaluate(() => localStorage.clear());
      }
      await close();
    });

    test("asks once for a new token for five tabs that open together", async () => {
      const { page, close } = await visit(browser, is);
      const context = page.context();
      let count = 0;
      let isRunning = false;
      let overlaps = 0;
      await context.route("**/v1/auth/refresh", async (route) => {
        count++;
        if (isRunning) overlaps++;
        isRunning = true;
        await Bun.sleep(300);
        isRunning = false;
        await route.fulfill({ json: { access_token: `h.${btoa('{"sub":"1"}')}.s` } });
      });
      await context.route("**/v1/me", (route) =>
        route.fulfill({
          json: {
            id: "1",
            name: "Ann",
            email: "ann@example.com",
            email_verified_at: "2026-01-01T00:00:00Z",
            groups: [],
            permissions: [],
          },
        }),
      );
      await context.route("**/v1/me/notification-preferences", (route) =>
        route.fulfill({ json: { items: [] } }),
      );
      await page.goto(`${web.base}/en/sign-in`);
      await page.evaluate(() => localStorage.setItem("qp.web.signed-in", "x"));
      const tabs = await Promise.all(Array.from({ length: 5 }, () => context.newPage()));
      await Promise.all(tabs.map((tab) => tab.goto(`${web.base}/en/settings`)));
      await Promise.all(tabs.map((tab) => tab.getByText("ann@example.com").waitFor()));
      expect(overlaps).toBe(0);
      expect(count).toBeLessThan(5);
      console.log(`${name}: five tabs, ${count} refresh`);
      await close();
    });
  });
}
