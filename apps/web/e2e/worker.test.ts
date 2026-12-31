// The service worker as it is built, in a browser of its own making: what it keeps, and what it never does.
import { beforeEach, expect, test } from "bun:test";
import { join } from "node:path";

const ORIGIN = "https://web.example";
const FILE = join(import.meta.dir, "../dist/client/sw.js");

type Handler = (event: object) => void;
let handlers: Map<string, Handler>;
let caches: Map<string, Map<string, Response>>;
let isOnline: boolean;
let hasClaimed = false;
let asked: string[];
/** What the server does not have (any more). */
let gone: string[];
let connection: { saveData: boolean } | undefined;

const pathOf = (input: Request | string) =>
  new URL(input instanceof Request ? input.url : input, ORIGIN).pathname;
const cacheOf = (kept: Map<string, Response>) => ({
  addAll: async (all: Request[]) =>
    all.forEach((one) => kept.set(pathOf(one), new Response(`kept ${pathOf(one)}`))),
  match: async (one: Request | string) => kept.get(pathOf(one))?.clone(),
  put: async (one: Request | string, answer: Response) => void kept.set(pathOf(one), answer),
});
const open = (name: string) => {
  if (!caches.has(name)) caches.set(name, new Map());
  return caches.get(name)!;
};

/** Sends an event, and gives what the page gets, or undefined when the worker leaves it alone. */
async function send(type: string, event: object = {}): Promise<Response | undefined> {
  let answer: Promise<Response> | undefined;
  const work: Promise<unknown>[] = [];
  handlers.get(type)!({
    preloadResponse: Promise.resolve(undefined),
    waitUntil: (one: Promise<unknown>) => work.push(one),
    respondWith: (one: Promise<Response>) => (answer = one),
    ...event,
  });
  const got = await answer;
  await Promise.all(work);
  return got;
}
const get = (path: string, mode = "cors", headers: Record<string, string> = {}, method = "GET") =>
  send("fetch", {
    // "navigate" cannot be given to a Request by a script.
    request: Object.defineProperty(
      new Request(new URL(path, ORIGIN), { headers, method }),
      "mode",
      { value: mode },
    ),
  });
const kept = () => [...caches.values()].flatMap((cache) => [...cache.keys()]);

beforeEach(async () => {
  handlers = new Map();
  caches = new Map();
  asked = [];
  gone = [];
  connection = undefined;
  isOnline = true;
  const self = {
    location: new URL(ORIGIN),
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    registration: {},
    clients: { claim: async () => void (hasClaimed = true) },
  };
  const storage = {
    open: async (name: string) => cacheOf(open(name)),
    keys: async () => [...caches.keys()],
    delete: async (name: string) => caches.delete(name),
    match: async (one: Request | string, options?: { cacheName: string }) => {
      const all = options ? [open(options.cacheName)] : [...caches.values()];
      return all
        .find((cache) => cache.has(pathOf(one)))
        ?.get(pathOf(one))
        ?.clone();
    },
  };
  const ask = async (request: Request | string) => {
    asked.push(pathOf(request));
    if (!isOnline) throw new TypeError("Failed to fetch");
    const status = gone.includes(pathOf(request)) ? 404 : 200;
    return new Response(`new ${pathOf(request)}`, { status });
  };
  class Relative extends Request {
    constructor(input: string, init?: RequestInit) {
      super(new URL(input, ORIGIN), init);
    }
  }
  // oxlint-disable-next-line typescript/no-implied-eval -- our own file, which has to run outside a browser
  new Function("self", "caches", "fetch", "Request", "navigator", await Bun.file(FILE).text())(
    self,
    storage,
    ask,
    Relative,
    {
      get connection() {
        return connection;
      },
    },
  );
  open("qp-app-of-the-last-release").set("/assets/old.js", new Response());
  open("of-somebody-else").set("/", new Response());
  await send("install");
  await send("activate");
});

test("keeps the offline page of every language, and lets the files of the last release go", () => {
  expect(kept().sort()).toEqual(
    [
      "/",
      "/",
      "/bn/offline",
      "/en/offline",
      "/fa/offline",
      "/fr/offline",
      "/zh-Hans/offline",
    ].sort(),
  );
  expect([...caches.keys()]).not.toContain("qp-app-of-the-last-release");
  expect([...caches.keys()]).toContain("of-somebody-else");
});

test("shows the page of the server while there is one, and keeps none", async () => {
  const before = kept();
  expect(await (await get("/fa/surah/2", "navigate"))!.text()).toBe("new /fa/surah/2");
  expect(kept()).toEqual(before);
});

test("says in the language of the address that there is no connection", async () => {
  isOnline = false;
  expect(await (await get("/fa/surah/2", "navigate"))!.text()).toBe("kept /fa/offline");
  expect(await (await get("/surah/2", "navigate"))!.text()).toBe("kept /");
});

test("takes the token of a link out of the address first, however it is written (ACC-2)", async () => {
  isOnline = false;
  for (const path of [
    "/en/verify-email?token=x",
    "/en/Reset-Password?token=x",
    "/fr/verify-email%3Ftoken=x",
  ]) {
    expect(await (await get(path, "navigate"))!.text(), path).toBe("kept /");
  }
  expect(await (await get("/en/verify-email", "navigate"))!.text()).toBe("kept /en/offline");
});

test("keeps the files of the app", async () => {
  await get("/assets/app-1.js");
  isOnline = false;
  expect(await (await get("/assets/app-1.js"))!.text()).toBe("new /assets/app-1.js");
  expect(asked).toEqual(["/assets/app-1.js"]);
});

test("keeps no answer that is not the file", async () => {
  gone = ["/assets/app-1.js"];
  expect((await get("/assets/app-1.js"))!.status).toBe(404);
  gone = [];
  // Asked again, and not answered from what is kept.
  expect((await get("/assets/app-1.js"))!.status).toBe(200);
});

const FILES = [...new Bun.Glob("assets/*.{js,css}").scanSync(join(FILE, ".."))]
  .filter((name) => !name.includes("chinese-font"))
  .map((name) => `/${name}`)
  .sort();

test("fetches the scripts of its release ahead, so that a release ends no sound (LSN-12)", async () => {
  expect(hasClaimed).toBe(true);
  await get(FILES[3]!);
  await send("message", { data: "something else" });
  expect(asked).toHaveLength(1);
  await send("message", { data: "fetch ahead" });
  expect(FILES.length).toBeGreaterThan(20);
  // Each once: what is here already is not asked for.
  expect(asked.toSorted()).toEqual(FILES);
  await send("message", { data: "fetch ahead" });
  expect(asked).toHaveLength(FILES.length);
  gone = FILES;
  for (const path of FILES) expect((await get(path))!.status).toBe(200);
});

test("fetches nothing ahead for whoever saves data, and stops where its release is gone", async () => {
  connection = { saveData: true };
  await send("message", { data: "fetch ahead" });
  expect(asked).toEqual([]);
  connection = { saveData: false };
  gone = [FILES[2]!];
  await send("message", { data: "fetch ahead" });
  expect(asked).toEqual(FILES.slice(0, 3));
  expect(kept()).not.toContain(FILES[2]!);
  // Without a connection it says nothing, and goes on the next time.
  gone = [];
  isOnline = false;
  await send("message", { data: "fetch ahead" });
  isOnline = true;
  await send("message", { data: "fetch ahead" });
  for (const path of FILES) expect(kept()).toContain(path);
});

test("finds a file in the cache of another release, whose worker waits", async () => {
  open("qp-app-of-the-next-release").set("/assets/next.js", new Response("ahead"));
  expect(await (await get("/assets/next.js"))!.text()).toBe("ahead");
  expect(asked).toEqual([]);
});

test("never touches sound, the API, texts or what is sent (S35)", async () => {
  const before = kept();
  for (const path of [
    "/v1/me",
    "/v1/ayahs/2:255",
    "/stand-in/surahs.en.json",
    "/sound/1.mp3",
    "https://media.example/assets/1.m4a",
  ]) {
    expect(await get(path), path).toBeUndefined();
  }
  expect(await get("/assets/1.m4a", "no-cors", { Range: "bytes=0-" })).toBeUndefined();
  expect(await get("/en", "navigate", {}, "POST")).toBeUndefined();
  expect(kept()).toEqual(before);
});
