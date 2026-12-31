import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, expect, it } from "vitest";

import { answerFrom } from "./files.ts";

let folder: string;
let answer: (request: Request) => Response;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "static-app-"));
  const files = {
    "client/index.html": "the page",
    "client/favicon.ico": "an icon",
    "client/assets/app-1a2b.js": "a script",
    "secret.txt": "a secret",
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, name)), { recursive: true });
    await Bun.write(join(folder, name), text);
  }
  answer = await answerFrom(join(folder, "client"), "default-src 'self'");
});
afterAll(() => rm(folder, { recursive: true }));

const get = (path: string, method = "GET"): Response =>
  answer(new Request(`http://app.test${path}`, { method }));

it.each(["/", "/groups/7?tab=2", "/index.html"])("answers %s with the page", async (path) => {
  const page = get(path);
  expect(page.status).toBe(200);
  expect(await page.text()).toBe("the page");
  // A release shows at the next load, not when a cache forgets the last one.
  expect(page.headers.get("Cache-Control")).toBe("no-cache");
  expect(page.headers.get("Content-Type")).toContain("text/html");
  expect(page.headers.get("Content-Security-Policy")).toBe("default-src 'self'");
  expect(page.headers.get("X-Content-Type-Options")).toBe("nosniff");
});

it("lets a browser keep what has its content in its name", async () => {
  const script = get("/assets/app-1a2b.js");
  expect(await script.text()).toBe("a script");
  expect(script.headers.get("Cache-Control")).toContain("immutable");
  expect(script.headers.get("Content-Type")).toContain("javascript");
  expect(get("/favicon.ico").headers.get("Cache-Control")).toBe("no-cache");
});

it("says that a script of an older release is gone, instead of giving the page", () => {
  const gone = get("/assets/app-0000.js");
  expect(gone.status).toBe(404);
  expect(gone.headers.get("Cache-Control")).toBe("no-store");
});

it.each([
  "/../secret.txt",
  "/%2e%2e/secret.txt",
  "/..%2fsecret.txt",
  "/assets/..%2f..%2fsecret.txt",
])("gives nothing outside of its folder: %s", async (path) => {
  expect(await get(path).text()).not.toContain("a secret");
});

it("only gives", () => {
  expect(get("/", "HEAD").status).toBe(200);
  const refused = get("/", "POST");
  expect(refused.status).toBe(405);
  expect(refused.headers.get("Allow")).toBe("GET, HEAD");
});
