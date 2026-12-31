// The built app in real browsers: what jsdom does not have, such as a place on the page.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Browser, Page } from "playwright-core";

import { BROWSERS, isReady, visit } from "./browsers";
import { HOME, LANGUAGES, startServer, type Running } from "./run";

let web: Running;
beforeAll(async () => {
  web = await startServer();
}, 30_000);
afterAll(() => web?.stop());

const at = (page: Page): Promise<number> => page.evaluate(() => Math.round(scrollY));
const goTo = async (page: Page, y: number): Promise<void> => {
  await page.evaluate((to) => scrollTo(0, to), y);
  await page.waitForFunction((to) => Math.abs(scrollY - to) < 2, y);
  // The event comes with the next frame.
  await page.waitForTimeout(100);
};
/** Presses without moving the page to it, which a finger does not need. */
const press = (page: Page, link: string): Promise<void> =>
  page
    .locator(link)
    .first()
    .evaluate((one: HTMLElement) => one.click());
/** Notes from now on whether something stood in the place of the page. */
const watchForSkeleton = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const seen = window as unknown as { skeleton: number };
    seen.skeleton = 0;
    new MutationObserver(() => {
      if (document.querySelector("#main[aria-busy], [aria-busy=true]")) seen.skeleton++;
    }).observe(document.body, { childList: true, subtree: true });
  });
const skeletons = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { skeleton: number }).skeleton);
const SEARCH = 'a[href$="/search"]';
/** The scripts and styles of a release that the service worker fetches ahead. */
const SCRIPTS = [
  ...new Bun.Glob("dist/client/assets/*.{js,css}").scanSync({ cwd: HOME, onlyFiles: true }),
].filter((name) => !name.includes("chinese-font")).length;
const later = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe.each(BROWSERS)("$name", ({ open, is }) => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await open();
  }, 30_000);
  afterAll(() => browser?.close());

  test("takes over every page as the server wrote it", async () => {
    const { page, complaints, close } = await visit(browser, is);
    for (const language of LANGUAGES) {
      for (const path of ["", "/search?q=2", "/nothing"]) {
        await page.goto(`${web.base}/${language}${path}`);
        const before = await page.locator("body").innerText();
        await isReady(page);
        expect(await page.locator("body").innerText()).toBe(before);
        expect(complaints, `${language}${path}`).toEqual(path === "/nothing" ? [NOT_FOUND] : []);
        complaints.length = 0;
      }
    }
    await close();
  }, 60_000);

  test("the first page weighs less than 120 kB, and the menus come with the first touch", async () => {
    const { page, close } = await visit(browser, is, { serviceWorkers: "allow" });
    const asked = new Set<string>();
    page.context().on("request", (one) => asked.add(new URL(one.url()).pathname));
    await page.goto(`${web.base}/en`);
    await isReady(page);
    // What loads by itself does so once the browser is idle, and after 3 seconds in any case.
    await page.waitForTimeout(4_000);
    const parts = [...asked].filter((path) => !/^\/v1\/|\.woff2$/.test(path));
    // As live, where every browser takes brotli: over http, as here, WebKit asks for something else.
    const sizes = await Promise.all(
      parts.map(async (path) => {
        const init = { headers: { "Accept-Encoding": "br" }, decompress: false };
        const answer = await fetch(web.base + path, init);
        expect(answer.status, path).toBe(200);
        return (await answer.bytes()).length;
      }),
    );
    const total = sizes.reduce((sum, one) => sum + one, 0);
    console.log(`/en weighs ${(total / 1000).toFixed(1)} kB in ${parts.length} files`);
    expect(total).toBeLessThan(120_000);

    const before = asked.size;
    await page.mouse.move(5, 5);
    await page.mouse.down();
    await page.waitForTimeout(1_000);
    expect([...asked].slice(before).join()).toMatch(/AccountBox|MenuSheet/);
    await page.mouse.up();
    // They are there when the button is pressed, also without a connection.
    await page.context().setOffline(true);
    const button = page.locator("[aria-haspopup=dialog]:visible").first();
    await button.click();
    await page.getByRole("dialog").waitFor();
    await close();
  }, 30_000);

  test("shows the kept theme before anything else", async () => {
    const { page, close } = await visit(browser, is, { colorScheme: "light" });
    await page.goto(`${web.base}/en`);
    await isReady(page);
    await page.evaluate(() => localStorage.setItem("qp.web.theme", "dark"));
    // The app never comes: only what is in the page itself can have done it.
    await page.route("**/assets/*.js", () => {});
    await page.reload({ waitUntil: "commit" });
    await page.locator("footer").waitFor();
    expect(await page.locator("html").getAttribute("data-theme")).toBe("dark");
    await close();
  }, 30_000);

  test("the icons have the colours of favicon.svg (tools/icons.ts)", async () => {
    const { page, close } = await visit(browser, is);
    await page.goto(`${web.base}/en/offline`);
    const grounds = await page.evaluate(async () => {
      const groundOf = async (path: string): Promise<string> => {
        const icon = new Image();
        icon.src = path;
        await icon.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 100;
        const pen = canvas.getContext("2d")!;
        pen.drawImage(icon, 0, 0, 100, 100);
        // Below the top edge, in the middle.
        return pen.getImageData(50, 6, 1, 1).data.join();
      };
      const icons = ["app-192", "app-512", "app-maskable-512", "apple-180"];
      // The test tool holds back /favicon.ico itself.
      const paths = ["/favicon.svg", "/favicon.ico?1", ...icons.map((one) => `/icons/${one}.png`)];
      return Promise.all(paths.map(groundOf));
    });
    expect(grounds).toHaveLength(6);
    expect(new Set(grounds).size).toBe(1);
    await close();
  }, 30_000);

  test("an address without a language leads on, with all that stands behind it", async () => {
    const { page, close } = await visit(browser, is, { locale: "fr-CA" });
    for (const path of ["/search?q=2&b=%22#there", "/?q=1#a", "/"]) {
      await page.goto(web.base + path);
      await page.waitForURL(`${web.base}/fr${path === "/" ? "" : path.replace(/^\/(?=\?)/, "")}`);
    }
    await close();
  }, 30_000);

  test("gets a page whose script did not come without loading anew, and then has the focus", async () => {
    const first = await visit(browser, is);
    await first.page.goto(`${web.base}/en`);
    await isReady(first.page);
    const asked = first.page.waitForRequest(/\/assets\/.*\.js$/);
    await press(first.page, SEARCH);
    const file = (await asked).url();
    await first.close();

    const { page, close } = await visit(browser, is);
    let isGone = true;
    await page.route(file, (route) => (isGone ? route.fulfill({ status: 404 }) : route.continue()));
    await page.goto(`${web.base}/en`);
    await isReady(page);
    await page.evaluate(() => Object.assign(window, { isTheSame: true }));
    await press(page, SEARCH);
    const again = page.getByRole("button", { name: "Try again" });
    await again.waitFor();
    isGone = false;
    await again.click();
    await page.getByRole("heading", { name: "Search", exact: true }).waitFor();
    expect(await page.evaluate(() => "isTheSame" in window)).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("H1");
    await close();
  }, 30_000);

  test("opens every page after a release took its files away, without loading anew (LSN-12)", async () => {
    const mine = await startServer();
    const { page, close } = await visit(browser, is, { serviceWorkers: "allow" });
    await page.goto(`${mine.base}/en`);
    await isReady(page);
    await page.evaluate(() => Object.assign(window, { isTheSame: true }));
    await page.mouse.click(5, 5);
    const kept = (): Promise<number> =>
      page.evaluate(async () => {
        const names = (await caches.keys()).filter((name) => name.startsWith("qp-app-"));
        const all = await Promise.all(names.map(async (one) => (await caches.open(one)).keys()));
        return all.flat().filter((one) => /\/assets\/.*\.(js|css)$/.test(one.url)).length;
      });
    while ((await kept()) < SCRIPTS) await page.waitForTimeout(100);
    mine.stop();
    await press(page, SEARCH);
    await page.getByRole("heading", { name: "Search", exact: true }).waitFor();
    expect(await page.evaluate(() => "isTheSame" in window)).toBe(true);
    await close();
  }, 40_000);

  test("a Chinese page stands in the font of the device, and in 300 kB of ours without one (S56)", async () => {
    const home = await mkdtemp(join(tmpdir(), "qp-fonts-"));
    const file = join(home, "fonts.conf");
    // This machine, without the fonts that have a Chinese letter.
    const chinese = await new Response(
      Bun.spawn(["fc-list", ":charset=56fd", "--format", "<glob>%{file}</glob>\n"]).stdout,
    ).text();
    await Bun.write(
      file,
      `<fontconfig><dir>/usr/share/fonts</dir><cachedir>${home}/cache</cachedir>
        <selectfont><rejectfont>${chinese}</rejectfont></selectfont></fontconfig>`,
    );
    const bare = await open(file);
    for (const [machine, has] of [
      [browser, true],
      [bare, false],
    ] as const) {
      const { page, close } = await visit(machine, is);
      let size = 0;
      const asked: Promise<void>[] = [];
      page.on("response", (answer) => {
        if (!answer.url().includes("noto-sans-sc")) return;
        asked.push(answer.body().then((body) => void (size += body.length)));
      });
      await page.goto(`${web.base}/zh-Hans`);
      await isReady(page);
      // A font is asked for after the page is drawn, and nobody says when the last one was.
      for (let tries = 0; !has && asked.length < 3 && tries < 100; tries++) {
        await page.waitForTimeout(100);
      }
      await page.waitForTimeout(500);
      await Promise.all(asked);
      if (has) expect(asked).toHaveLength(0);
      else {
        expect(asked.length).toBeGreaterThan(2);
        expect(size).toBeLessThan(300_000);
        console.log(`without a Chinese font: ${asked.length} files, ${size / 1000} kB`);
      }
      await close();
    }
    await bare.close();
    await rm(home, { recursive: true });
  }, 40_000);

  test("Back leads to where somebody was, without a step between", async () => {
    const { page, close } = await visit(browser, is);
    await page.goto(`${web.base}/en`);
    await isReady(page);
    await goTo(page, 2500);
    await watchForSkeleton(page);
    for (let time = 0; time < 3; time++) {
      await press(page, SEARCH);
      await page.waitForURL("**/en/search");
      await page.waitForTimeout(150);
      expect(await at(page)).toBe(0);
      await page.goBack();
      await page.waitForURL("**/en");
      await page.waitForTimeout(300);
      expect(await at(page)).toBe(2500);
    }
    expect(await skeletons(page)).toBe(0);
    await close();
  }, 30_000);

  test("the same page in another language stays where it is, however long that takes", async () => {
    const { page, close } = await visit(browser, is);
    for (const ms of [0, 400]) {
      await page.goto(`${web.base}/en`);
      await isReady(page);
      await page.route(/messages\.|\/stand-in\//, async (route) => {
        await later(ms);
        await route.continue();
      });
      await goTo(page, 2000);
      await watchForSkeleton(page);
      for (const language of ["fr", "fa"]) {
        await press(page, `footer a[hreflang="${language}"]`);
        await page.waitForURL(`**/${language}`);
        await page.waitForTimeout(200);
        // The browser keeps in view what was in view, and the words are not all as long.
        expect(Math.abs((await at(page)) - 2000)).toBeLessThan(300);
      }
      expect(await skeletons(page)).toBe(0);
      await page.unrouteAll({ behavior: "wait" });
    }
    await close();
  }, 30_000);

  test("a language that did not come is there after trying again, with the focus on it", async () => {
    const { page, close } = await visit(browser, is);
    let isGone = true;
    await page.route(/\/assets\/messages\.fr-/, (route) =>
      isGone ? route.fulfill({ status: 404 }) : route.continue(),
    );
    await page.goto(`${web.base}/en`);
    await isReady(page);
    await press(page, 'footer a[hreflang="fr"]');
    const again = page.getByRole("button", { name: "Try again" });
    await again.waitFor();
    expect(page.url()).toEndWith("/en");
    isGone = false;
    await again.click();
    await page.waitForURL("**/fr");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("hreflang"))).toBe("fr");
    await close();
  }, 30_000);

  test("every page follows its language, with what stands behind its address (LOC-5)", async () => {
    const { page, close } = await visit(browser, is);
    for (const path of ["/search?q=2#there", "/search", "/nothing", ""]) {
      await page.goto(`${web.base}/en${path}`);
      await isReady(page);
      // The last one is pressed while the one before is on its way.
      for (const language of ["fr", "bn"]) {
        await press(page, `footer a[hreflang="${language}"]`);
        await page.waitForTimeout(5);
      }
      await page.waitForURL(`${web.base}/bn${path}`);
      expect(await page.locator("html").getAttribute("lang")).toBe("bn");
    }
    await close();
  }, 30_000);

  test("says soon that a page is on its way, and Back finds the place on a slow line too", async () => {
    const { page, close } = await visit(browser, is);
    await page.clock.install();
    await page.goto(`${web.base}/en`);
    await isReady(page);
    await page.route(/\/assets\/search-|\/stand-in\//, async (route) => {
      await later(700);
      await route.continue();
    });
    await goTo(page, 2500);
    await press(page, SEARCH);
    await page.locator("[aria-busy=true]").waitFor();
    expect(page.url()).toEndWith("/en/search");
    await page.locator("h1").waitFor();
    await page.goBack();
    await page.waitForTimeout(200);
    expect(await at(page)).toBe(2500);
    // From a page without the Surahs, and so late that they have to be fetched again.
    await page.evaluate(() => {
      document.querySelector("footer p")!.innerHTML = '<a id="there" href="/en/nothing">there</a>';
    });
    await press(page, "#there");
    await page.waitForURL("**/nothing");
    await page.clock.fastForward("30:00");
    await page.goBack();
    await page.locator("[aria-busy=true]").waitFor();
    await page.locator("h1").waitFor();
    await page.waitForTimeout(200);
    expect(await at(page)).toBe(2500);
    // A new page begins at its top, also when it is late.
    await press(page, "#there");
    await page.waitForURL("**/nothing");
    await page.clock.fastForward("30:00");
    await press(page, "header a");
    await page.locator("[aria-busy=true]").waitFor();
    await page.locator("h1").waitFor();
    await page.waitForTimeout(200);
    expect(await at(page)).toBe(0);
    await close();
  }, 30_000);
});

const NOT_FOUND = "Failed to load resource: the server responded with a status of 404 (Not Found)";
