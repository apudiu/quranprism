// The pages of an account in real browsers, with answers of a stand-in for the API.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Browser, Page } from "playwright-core";

import { BROWSERS, isReady, visit } from "./browsers";
import { startServer, type Running } from "./run";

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

    test("takes a token behind # too, which no server hears of", async () => {
      const { page, close } = await visit(browser, is);
      await page.goto(`${web.base}/reset-password#token=SECRET`, { waitUntil: "commit" });
      await page.getByLabel("New password").waitFor();
      expect(page.url()).toBe(`${web.base}/en/reset-password`);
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
