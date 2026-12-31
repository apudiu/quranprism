import { listGroups } from "@qp/api-client";
import { focusManager, onlineManager } from "@tanstack/solid-query";
import { Errored, For, Loading, Show, createEffect, createSignal, lazy } from "solid-js";
import { attribution } from "solid-js/attribution";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApiInfiniteQuery, useApiQuery, type ApiQueryOptions } from "~/lib/api-query";
import {
  fakeBrowser,
  openTab,
  signedInAs,
  until,
  type FakeAPI,
  type Tab,
  listOf,
} from "~/lib/testing";

const LIST = "GET /v1/admin/groups";
const answerWith = (name: string): Response => listOf([{ id: "1", name }]);
let api: FakeAPI;
let tab: Tab;

function useName(more: Partial<ApiQueryOptions<string>> = {}) {
  return useApiQuery(() => ({
    queryKey: ["name"],
    queryFn: async ({ signal }) => (await listGroups({}, { signal })).items[0]!.name,
    ...more,
  }));
}

function Name(props: { more?: Partial<ApiQueryOptions<string>> }) {
  const me = useName(props.more);
  return (
    <p>
      {me.isPending ? "loading" : "settled"} · {me.data ?? "no name"} ·{" "}
      <Show when={me.error} fallback="fine">
        an error
      </Show>
      <button onClick={me.refetch} />
    </p>
  );
}

beforeEach(() => {
  api = fakeBrowser();
  api.routes[LIST] = () => answerWith("Editors");
  signedInAs("ann");
  // These watch the answers and not the session, which otherwise waits until the page has time.
  vi.stubGlobal("requestIdleCallback", (run: () => void) => (run(), 0));
  vi.stubGlobal("cancelIdleCallback", () => undefined);
});

afterEach(() => {
  tab.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const settle = () => new Promise((r) => setTimeout(r, 30));

it.each([403, 404, 422, 429])("shows a %i at once, without asking again", async (status) => {
  api.fail(LIST, status);
  tab = openTab(() => <Name />);
  await tab.shows("settled · no name · an error");
  await new Promise((r) => setTimeout(r, 1200));
  expect(api.times(LIST)).toBe(1);
});

it("asks a failing API twice more, but not one that says to wait longer", async () => {
  api.fail(LIST, 503, {}, { "Retry-After": "30" });
  tab = openTab(() => <Name />);
  await tab.shows("an error");
  expect(api.times(LIST)).toBe(1);
  tab.close();

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  api.asked = [];
  api.fail(LIST, 500);
  tab = openTab(() => <Name />);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(tab.root.textContent).toContain("an error");
  expect(api.times(LIST)).toBe(3);
});

it("keeps the last answer when asking again fails", async () => {
  tab = openTab(() => <Name />);
  await tab.shows("Editors");
  api.fail(LIST, 404);
  tab.root.querySelector("button")!.click();
  await tab.shows("Editors · an error");
});

it("fails when there is no network, instead of waiting for it", async () => {
  onlineManager.setOnline(false);
  api.fail(LIST, 404);
  tab = openTab(() => <Name />);
  await tab.shows("settled · no name · an error");
  onlineManager.setOnline(true);
});

it("stops saying it is loading when the session cannot be confirmed", async () => {
  api.fail("POST /v1/auth/refresh", 500);
  tab = openTab(() => <Name />);
  await tab.shows("settled · no name");
});

it("asks again by itself until told to stop", async () => {
  let n = 0;
  api.routes[LIST] = () => answerWith(`answer ${++n}`);
  tab = openTab(() => (
    <Name more={{ pollEvery: (data) => (data === "answer 3" ? undefined : 10) }} />
  ));
  await tab.shows("answer 3");
  await settle();
  expect(n).toBe(3);
});

it.each([
  ["it is not old", 1_000, undefined, 1],
  ["it is old", 60_000, undefined, 2],
  ["it always counts as old", 1_000, true, 2],
])("asks again on the return to the tab when %s", async (_, away, isAlwaysOld, times) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  tab = openTab(() => <Name more={{ isAlwaysOld }} />);
  await tab.shows("Editors");
  vi.setSystemTime(Date.now() + away);
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await settle();
  expect(api.times(LIST)).toBe(times);
  focusManager.setFocused(undefined);
});

it("asks what somebody may do again when the API refuses them", async () => {
  tab = openTab(() => <Name />);
  await tab.shows("Editors");
  await until(() => expect(api.times("GET /v1/me")).toBe(1));
  api.fail(LIST, 403, { code: "insufficient_permissions" });
  tab.root.querySelector("button")!.click();
  await until(() => expect(api.times("GET /v1/me")).toBe(2));
});

it("cancels the request when nobody is waiting for it any more", async () => {
  let signal: AbortSignal | undefined;
  api.routes[LIST] = (req) => {
    signal = req.signal;
    return new Promise(() => undefined);
  };
  tab = openTab(() => <Name />);
  await until(() => expect(signal?.aborted).toBe(false));
  tab.close();
  await until(() => expect(signal?.aborted).toBe(true));
});

it.each([true, false])("a changed filter, with keepPrevious %s", async (keepPrevious) => {
  const answers: Record<string, (name: string) => void> = {};
  let setFilter!: (value: string) => void;
  tab = openTab(() => {
    const [filter, set] = createSignal("a");
    setFilter = set;
    const list = useApiQuery(() => {
      const staticKey = filter();
      return {
        queryKey: ["list", staticKey],
        queryFn: () => new Promise<string>((resolve) => (answers[staticKey] = resolve)),
        keepPrevious,
      };
    });
    return (
      <p>
        [{filter()}] {list.data ?? "blank"} {list.isPrevious ? "old" : "new"}
        {list.isPending ? " loading" : ""}
      </p>
    );
  });
  await until(() => expect(answers.a).toBeDefined());
  answers.a!("list a");
  await tab.shows("[a] list a new");

  setFilter("b");
  // The filter itself answers at once, whatever its list is waiting for.
  await tab.shows(keepPrevious ? "[b] list a old loading" : "[b] blank new loading");
  await until(() => expect(answers.b).toBeDefined());
  answers.b!("list b");
  await tab.shows("[b] list b new");
});

it("refuses to keep the previous answer when that is one record", async () => {
  const Person = () => {
    const person = useApiQuery(() => ({
      queryKey: ["person"],
      queryFn: () => Promise.resolve({ id: "1" }),
      keepPrevious: true,
    }));
    return <p>{person.data?.id}</p>;
  };
  tab = openTab(() => (
    <Errored fallback={(error) => String(error())}>
      <Person />
    </Errored>
  ));
  await tab.shows("keepPrevious is for lists");
});

it("adds pages to a list until there are no more", async () => {
  const offsets: number[] = [];
  let fail = false;
  tab = openTab(() => {
    const list = useApiInfiniteQuery(() => ({
      queryKey: ["pages"],
      queryFn: ({ offset }) => {
        offsets.push(offset);
        if (fail) return Promise.reject(new TypeError("offline"));
        const items = offset === 0 ? [{ id: "a" }, { id: "b" }] : [{ id: "b" }, { id: "c" }];
        return Promise.resolve({ items, offset, total: 4 });
      },
    }));
    return (
      <p>
        <For each={list.data ?? []}>{(x) => <i>{x.id}</i>}</For> of {list.total}{" "}
        {list.hasMore ? "more" : "end"} {list.error ? "an error" : ""}
        <button onClick={list.loadMore} />
      </p>
    );
  });
  const more = () => tab.root.querySelector("button")!.click();
  tab.cache.setDefaultOptions({ queries: { retry: false } });
  await tab.shows("ab of 4 more");

  // A page that fails leaves the ones before it on screen.
  fail = true;
  more();
  await tab.shows("ab of 4 more an error");
  fail = false;
  more();
  more();
  // One that moved from the first page to the second while they were read stands there once.
  await tab.shows("abc of 4 end");
  more();
  await settle();
  expect(offsets).toEqual([0, 2, 2]);
});

it("ends at a page without rows, whatever the total says", async () => {
  tab = openTab(() => {
    const list = useApiInfiniteQuery(() => ({
      queryKey: ["empty"],
      queryFn: ({ offset }) => Promise.resolve({ items: null, offset, total: 9 }),
    }));
    return <p>{list.data ? `${list.data.length} ${list.hasMore ? "more" : "end"}` : ""}</p>;
  });
  await tab.shows("0 end");
});

it("keeps the rows of a list that is asked again, and holds nothing back meanwhile", async () => {
  attribution.enable();
  const answers = [
    [
      { id: "1", name: "one" },
      { id: "2", name: "two", note: "!" },
    ],
    [
      { id: "3", name: "three" },
      { id: "2", name: "second" },
    ],
  ];
  let asked = 0;
  function List() {
    const list = useApiQuery(() => ({
      queryKey: ["list"],
      queryFn: async () => {
        const answer = answers[asked++] as { id: string; name: string; note?: string }[];
        if (asked > 1) await settle();
        return structuredClone(answer);
      },
    }));
    return (
      <ul>
        <For each={list.data ?? []}>
          {(row) => (
            <li>
              {row.name}
              {row.note}
            </li>
          )}
        </For>
      </ul>
    );
  }
  tab = openTab(() => <List />);
  await tab.shows("onetwo!");
  const second = tab.root.querySelectorAll("li")[1];
  const cached = tab.cache.getQueryData(["list"]);

  await tab.cache.refetchQueries({ queryKey: ["list"] });
  await tab.shows("threesecond");
  expect(tab.root.querySelectorAll("li")[1]).toBe(second);
  expect(second!.textContent).toBe("second");
  expect(cached).toEqual(answers[0]);
  expect(tab.cache.getQueryData(["list"])).toEqual(answers[1]);
  expect(attribution.history("hold").filter((hold) => hold.silent)).toEqual([]);
  attribution.disable();
});

/** Shows key "a", then each key of `order`, and returns what was on screen for each. */
async function visit<T>(
  answers: Record<string, T>,
  row: (data: T) => string,
  { keepPrevious = false, cached = false, order = ["b", "a", "b", "a"] } = {},
): Promise<string[]> {
  let show!: (key: string) => void;
  tab = openTab(() => {
    const [key, setKey] = createSignal("a");
    show = setKey;
    const query = useApiQuery(() => ({
      queryKey: ["visit", key()],
      keepPrevious,
      queryFn: () => Promise.resolve(structuredClone(answers[key()]!)),
    }));
    return (
      <Show when={query.data} fallback="nothing">
        {(data) => <>{row(data())}</>}
      </Show>
    );
  });
  if (cached) {
    for (const [key, data] of Object.entries(answers)) {
      tab.cache.setQueryData(["visit", key], structuredClone(data));
    }
  }
  await settle();
  const seen = [tab.root.textContent];
  for (const key of order) {
    show(key);
    await settle();
    seen.push(tab.root.textContent);
  }
  return seen;
}

describe.each([
  { keepPrevious: false, cached: false },
  { keepPrevious: true, cached: false },
  { keepPrevious: false, cached: true },
  { keepPrevious: true, cached: true },
])("going back to an earlier key, %o", (how) => {
  it("shows that key's rows, not the last one's", async () => {
    const surah = (ayahs: number) => [{ id: "s1", ayahs, audio: { files: ayahs * 2 } }];
    const text = (rows: ReturnType<typeof surah>) =>
      rows.map((r) => `${r.ayahs} ${r.audio.files}`).join();
    expect(await visit({ a: surah(7), b: surah(3) }, text, how)).toEqual([
      "7 14",
      "3 6",
      "7 14",
      "3 6",
      "7 14",
    ]);
  });

  it("shows that key's record, which has no id", async () => {
    const answers = {
      a: { name: "Ann", voice: { key: "1" } },
      b: { name: "Bob", voice: { key: "2" } },
      c: { name: "Cy", voice: { key: "3" } },
    };
    const text = (r: { name: string; voice: { key: string } }) => `${r.name} ${r.voice.key}`;
    expect(await visit(answers, text, { ...how, order: ["b", "a", "c", "b", "a"] })).toEqual([
      "Ann 1",
      "Bob 2",
      "Ann 1",
      "Cy 3",
      "Bob 2",
      "Ann 1",
    ]);
  });
});

it("shows the second of two answers that came in the same millisecond", async () => {
  tab = openTab(() => <Name />);
  await tab.shows("Editors");
  const updatedAt = Date.now() + 1000;
  tab.cache.setQueryData(["name"], "First", { updatedAt });
  await tab.shows("First");
  tab.cache.setQueryData(["name"], "Second", { updatedAt });
  await tab.shows("Second");
});

it.each([
  ["without an id", [{ name: "Ann" }], true],
  ["with the same id", { rows: [{ id: "1" }, { id: "1" }] }, true],
  ["with an id each", { rows: [{ id: "1" }, { id: "2" }], tags: ["x", "x"] }, false],
])("warns in dev about rows %s", async (_, data, warns) => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  await visit<unknown>({ a: data }, () => "", { order: [] });
  expect(warn.mock.calls.flat().join().includes('needs an "id"')).toBe(warns);
  warn.mockRestore();
});

it("shows the next person nothing on the page of the last one: theirs is another document", async () => {
  const seen: string[] = [];
  function Watched() {
    const me = useName();
    createEffect(
      () => me.data,
      (name) => void seen.push(name ?? "nothing"),
    );
    return <p>{me.data}</p>;
  }
  tab = openTab(() => <Watched />);
  await tab.shows("Editors");
  await tab.session.signOut();
  await settle();
  seen.length = 0;

  const before = api.times(LIST);
  await tab.session.signIn("bob@example.com", "x", "/");
  await settle();
  expect(tab.root.textContent).toBe("");
  expect(api.times(LIST)).toBe(before);
  expect(seen).not.toContain("Editors");
});

it.each(["one answer", "pages"])(
  "a read of %s ends after 30 seconds, and can be tried again",
  async (kind) => {
    let asked = 0;
    let signal!: AbortSignal;
    let isDead = true;
    const read = <T,>(answer: T, given: AbortSignal): Promise<T> => {
      asked++;
      signal = given;
      return isDead ? new Promise(() => undefined) : Promise.resolve(answer);
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      tab = openTab(() => {
        const one = useApiQuery(() => ({
          queryKey: ["one"],
          enabled: kind === "one answer",
          queryFn: (c) => read({ name: "it came" }, c.signal),
        }));
        const pages = useApiInfiniteQuery(() => ({
          queryKey: ["pages"],
          enabled: kind === "pages",
          queryFn: (c) => read({ items: ["it came"], offset: 0, total: 1 }, c.signal),
        }));
        const query = kind === "pages" ? pages : one;
        return (
          <p>
            {query.error ? "an error" : (one.data?.name ?? pages.data?.[0] ?? "waiting")}
            <button onClick={() => query.refetch()} />
          </p>
        );
      });
      const pass = async (ms: number) => {
        for (let i = 0; i < 10; i++) {
          await vi.advanceTimersByTimeAsync(ms / 10);
        }
      };
      await pass(29_000);
      expect(asked).toBe(1);
      expect(tab.root.textContent).toBe("waiting");
      await pass(2_000);
      expect(tab.root.textContent).toBe("an error");
      // The request itself ends too, and nobody asked for another half minute.
      expect(signal.aborted).toBe(true);
      await pass(10_000);
      expect(asked).toBe(1);
      isDead = false;
      tab.root.querySelector("button")!.click();
      await pass(100);
      expect(tab.root.textContent).toBe("it came");
    } finally {
      vi.useRealTimers();
    }
  },
);

it("shows a part whose code comes just as the answer changes every list as it is now", async () => {
  interface Import {
    id: string;
    state: string;
    file: { names: string[]; columns: { id: string; name: string }[] };
  }
  let now: Import = { id: "1", state: "checking", file: { names: ["old"], columns: [] } };
  const Part = lazy(async () => {
    await settle();
    return {
      default: (props: { file: Import["file"] }) => (
        <>
          <For each={props.file.names}>{(name) => <b>{name}, </b>}</For>
          <For each={props.file.columns}>{(column) => <b>{column.name}, </b>}</For>
          that is all
        </>
      ),
    };
  });
  let refetch!: () => void;
  tab = openTab(() => {
    const query = useApiQuery(() => ({
      queryKey: ["import"],
      queryFn: () => Promise.resolve(structuredClone(now)),
    }));
    refetch = () => query.refetch();
    return (
      <Show when={query.data} fallback="loading">
        {(data) => (
          <Loading>
            {data().state}:{" "}
            <Show when={data().state === "ready"}>{<Part file={data().file} />}</Show>
          </Loading>
        )}
      </Show>
    );
  });
  await tab.shows("checking");
  const columns = [
    { id: "1", name: "Voice" },
    { id: "2", name: "Language" },
  ];
  now = { id: "1", state: "ready", file: { names: ["old", "new"], columns } };
  refetch();
  await tab.shows("that is all");
  await until(() =>
    expect(tab.root.textContent).toBe("ready: old, new, Voice, Language, that is all"),
  );
});
