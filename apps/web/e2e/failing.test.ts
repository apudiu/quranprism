// Pages that ask the API, when it does not answer as it should. Built with `--mode asks-the-api`.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import surahs from "../src/server/stand-in/surahs.json";
import { BROWSERS, isReady, visit } from "./browsers";
import { startServer, type Running } from "./run";

const FOLDER = "dist/asks-the-api";
let web: Running;
let api: ReturnType<typeof Bun.serve>;
let answer: (request: Request) => Response | Promise<Response>;
let asked: Headers[] = [];
let log = "";

const list = surahs.map(({ meanings, ...one }) => ({ ...one, meaning: meanings.en }));
const good = (cache = "public, max-age=60") =>
  Response.json(list, { headers: { "Cache-Control": cache } });

beforeAll(async () => {
  api = Bun.serve({
    port: 0,
    idleTimeout: 60,
    fetch: (request) => {
      // They are gone with the answer.
      asked.push(new Headers([...request.headers]));
      return answer(request);
    },
  });
  web = await startServer(FOLDER, { API_ORIGIN: api.url.origin });
  void (async () => {
    const words = new TextDecoder();
    for await (const part of web.server.stderr) log += words.decode(part);
  })();
}, 30_000);
afterAll(async () => {
  web?.stop();
  await api?.stop(true);
});
beforeEach(() => {
  answer = () => good();
  asked = [];
  log = "";
});

const cacheOf = ({ headers }: Response) => [
  headers.get("Cache-Control"),
  headers.get("CDN-Cache-Control"),
];

test("the CDN keeps a page that is for everybody", async () => {
  const page = await web.ask("/en", { "CF-IPCountry": "BD", Cookie: "qp_refresh=secret" });
  expect(page.status).toBe(200);
  expect(cacheOf(page)).toEqual(["public, max-age=0, must-revalidate", "public, max-age=60"]);
  expect(await page.text()).toContain("Al-Fatihah");
  expect(asked[0]!.get("CF-IPCountry")).toBe("BD");
  expect(asked[0]!.get("Cookie")).toBeNull();
});

test.each(["private, max-age=60", "no-store"])(
  "nobody keeps a page made of an answer that is %s",
  async (cache) => {
    answer = () => good(cache);
    for (const path of ["/en", "/fr/search?q=2"]) {
      const page = await web.ask(path);
      expect(page.status).toBe(200);
      expect(cacheOf(page)).toEqual(["private, no-store", null]);
      expect(page.headers.get("ETag")).toBeNull();
    }
    // The next one is for everybody again.
    answer = () => good();
    expect(cacheOf(await web.ask("/en"))[1]).toBe("public, max-age=60");
  },
);

const FAILURES: [string, () => Response | Promise<Response>][] = [
  ["it is broken", () => Response.json({ code: "internal", request_id: "r1" }, { status: 500 })],
  ["it asks to wait", () => new Response(null, { status: 503, headers: { "Retry-After": "9" } })],
  ["something else answers", () => new Response("<h1>Sign in to this network</h1>")],
  ["it leads elsewhere", () => new Response(null, { status: 302, headers: { Location: "/x" } })],
];
test.each(FAILURES)("a page is a 503, kept by nobody, when %s", async (_, fails) => {
  answer = fails;
  for (const path of ["/en", "/fa/search?q=2"]) {
    const page = await web.ask(path);
    expect(page.status).toBe(503);
    expect(cacheOf(page)).toEqual(["no-store", null]);
    const html = await page.text();
    // In the frame, and in the language of the page.
    expect(html).toContain(path === "/en" ? "Something went wrong" : "مشکلی پیش آمد");
    expect(html).toContain("<header");
    expect(html).not.toContain(api.url.host);
  }
  answer = () => good();
  expect((await web.ask("/en")).status).toBe(200);
});

test.each(BROWSERS)(
  "$name takes over a page that failed, and gets it with one press",
  async ({ open, is }) => {
    answer = () => new Response(null, { status: 500 });
    const browser = await open();
    const { page, complaints, close } = await visit(browser, is);
    await page.goto(`${web.base}/en/search?q=2`);
    await isReady(page);
    expect(complaints.filter((one) => !one.includes("status of 503"))).toEqual([]);
    await page.route("**/stand-in/surahs*", (route) => route.fulfill({ json: list }));
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("heading", { name: "Search", exact: true }).waitFor();
    await page.getByText("Al-Baqarah").waitFor();
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("H1");
    await close();
    await browser.close();
  },
  30_000,
);

test("a page does not wait for ever for the API", async () => {
  answer = async () => {
    await Bun.sleep(20_000);
    return good();
  };
  const since = performance.now();
  const page = await web.ask("/en");
  expect(page.status).toBe(503);
  const took = performance.now() - since;
  expect(took).toBeGreaterThan(4_000);
  expect(took).toBeLessThan(8_000);
  // Its line comes after the answer: the next test counts lines.
  while (!log.includes("\n")) await Bun.sleep(20);
}, 15_000);

test("writes down which page failed and why, and not who asked for what (PRV-16)", async () => {
  answer = () =>
    Response.json(
      { code: "internal", detail: "no luck with my secret at /x?q=my+secret", request_id: "r1" },
      { status: 500 },
    );
  await web.ask("/fr/search?q=my%20secret&more=other+words", {
    "X-Forwarded-For": "192.0.2.7",
    "CF-Connecting-IP": "192.0.2.7",
    "User-Agent": "a browser of somebody",
  });
  await Bun.sleep(200);
  const lines = log.trim().split("\n");
  expect(lines).toHaveLength(1);
  const line = JSON.parse(lines[0]!) as { route: string; status: number; cause: string[] };
  expect(line).toMatchObject({ level: "ERROR", route: "/:lang/search", status: 503 });
  expect(line.cause[0]).toContain("ApiError 500 internal (request r1)");
  for (const secret of ["secret", "other", "192.0.2.7", "somebody"]) {
    expect(lines[0]).not.toContain(secret);
  }
  // What went well, and a page that is not there, say nothing.
  answer = () => good();
  log = "";
  await web.ask("/en");
  await web.ask("/en/nothing");
  await Bun.sleep(200);
  expect(log).toBe("");
});

test("says why when nobody answers at all", async () => {
  const other = await startServer(FOLDER, { API_ORIGIN: "http://127.0.0.1:9" });
  expect((await other.ask("/en")).status).toBe(503);
  other.stop();
  expect(await new Response(other.server.stderr).text()).toMatch(/"cause":\[".*(connect|refused)/i);
});

test("ends as soon as the last page is sent, and takes no new one", async () => {
  const other = await startServer(FOLDER, { API_ORIGIN: api.url.origin });
  await other.ask("/en");
  answer = async () => {
    await Bun.sleep(1_500);
    return good();
  };
  const late = other.ask("/en");
  await Bun.sleep(300);
  const since = performance.now();
  other.server.kill("SIGTERM");
  await Bun.sleep(200);
  expect(
    await other.ask("/hc").then(
      () => "taken",
      () => "refused",
    ),
  ).toBe("refused");
  expect((await late).status).toBe(200);
  expect(await other.server.exited).toBe(0);
  expect(performance.now() - since).toBeLessThan(2_500);

  const idle = await startServer(FOLDER, { API_ORIGIN: api.url.origin });
  const then = performance.now();
  idle.server.kill("SIGTERM");
  expect(await idle.server.exited).toBe(0);
  expect(performance.now() - then).toBeLessThan(500);
});
