import { ApiError, createGroup, forgotPassword, listGroups } from "@qp/api-client";
import { createSignal, flush, untrack } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useApiMutation, type ApiMutation, type ApiMutationOptions } from "./api-mutation";
import { useApiQuery } from "./api-query";
import { NoAnswerError } from "./query";
import { NotSentError, UnclearSaveError } from "./save-errors";
import { useSessionState } from "./session-state";
import {
  fakeBrowser,
  openTab,
  signedInAs,
  until,
  type FakeAPI,
  type Tab,
  listOf,
} from "./testing/tab";

const SAVE = "POST /v1/admin/groups";
let api: FakeAPI;
let tab: Tab;
let save: ApiMutation<string>;
let answer: (res: Response) => void;

const LIST = "GET /v1/admin/groups";
type Extra = Partial<ApiMutationOptions<string, unknown>>;

function Form(props: { extra: Extra }) {
  const state = useSessionState();
  const list = useApiQuery(() => ({
    queryKey: ["groups", "list"],
    queryFn: async () => (await listGroups()).items[0]!.name,
  }));
  useApiQuery(() => ({
    queryKey: ["people"],
    queryFn: () => Promise.resolve({ items: [{ id: "1" }, { id: "2" }] }),
  }));
  save = useApiMutation<string, unknown>({
    mutationFn: (name) => createGroup({ name }),
    invalidates: () => [["groups"]],
    ...props.extra,
  });
  return (
    <p>
      {state()} · {list.data ?? "no list"} · {save.isPending ? "saving" : "idle"} ·{" "}
      {save.isBlocked ? "blocked" : "ready"} · {save.error?.message ?? "fine"}
    </p>
  );
}

const openPage = (extra: Extra = {}) => openTab(() => <Form extra={extra} />);

beforeEach(() => {
  api = fakeBrowser();
  api.routes[LIST] = () => listOf([{ id: "1", name: "Editors" }]);
  signedInAs("ann");
  api.routes[SAVE] = () => new Promise((resolve) => (answer = resolve));
});

afterEach(() => {
  tab.close();
  vi.unstubAllGlobals();
});

it("sends one request for two submits in the same moment", async () => {
  tab = openPage();
  await tab.shows("signed-in · Editors · idle · ready");
  const both = Promise.all([save.mutate("one"), save.mutate("one")]);
  await tab.shows("saving");
  answer(Response.json({}, { status: 201 }));
  expect(await both).toEqual([true, false]);
  expect(api.times(SAVE)).toBe(1);
  await tab.shows("idle · ready · fine");
});

it("asks again for what the save changed", async () => {
  tab = openPage();
  await tab.shows("Editors");
  const before = api.times(LIST);
  const saved = save.mutate("one");
  await tab.shows("saving");
  answer(Response.json({}));
  await saved;
  await until(() => expect(api.times(LIST)).toBe(before + 1));
});

it("keeps the error, does not try again by itself, and lets the person do it", async () => {
  tab = openPage();
  await tab.shows("ready");
  const failed = save.mutate("one");
  await tab.shows("saving");
  answer(Response.json({ detail: "too long" }, { status: 422 }));
  expect(await failed).toBe(false);
  await tab.shows("idle · ready · too long");
  expect(save.error).toBeInstanceOf(ApiError);
  await new Promise((r) => setTimeout(r, 1200));
  expect(api.times(SAVE)).toBe(1);

  const again = save.mutate("one");
  await tab.shows("saving · ready · fine");
  answer(Response.json({}));
  expect(await again).toBe(true);
});

it("fails without a network instead of sending later", async () => {
  tab = openPage();
  await tab.shows("ready");
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  window.dispatchEvent(new Event("offline"));
  api.routes[SAVE] = () => Promise.reject(new TypeError("Failed to fetch"));
  expect(await save.mutate("one")).toBe(false);
  await tab.shows("Failed to fetch");
  window.dispatchEvent(new Event("online"));
  await new Promise((r) => setTimeout(r, 30));
  expect(api.times(SAVE)).toBe(1);
});

it("does not hold the page back while it runs", async () => {
  tab = openPage();
  await tab.shows("signed-in");
  void save.mutate("slow");
  await tab.shows("saving");
  void tab.session.signOut();
  await tab.shows("signed-out · no list");
});

it("asks again for a list whose first answer was still on its way", async () => {
  let first!: (res: Response) => void;
  let listed = 0;
  api.routes[LIST] = () =>
    listed++ === 0
      ? new Promise((resolve) => (first = resolve))
      : listOf([{ id: "1", name: "with the new one" }]);
  api.routes[SAVE] = () => Response.json({}, { status: 201 });
  tab = openPage();
  await until(() => expect(listed).toBe(1));
  expect(await save.mutate("one")).toBe(true);
  first(listOf([{ id: "1", name: "without it" }]));
  await tab.shows("with the new one");
});

const lost = () => Promise.reject(new TypeError("Failed to fetch"));

it.each<[string, () => Response | Promise<Response>]>([
  ["no answer", lost],
  ["a 502", () => Response.json({}, { status: 502 })],
  ["an answer that breaks off", () => new Response('{"id": "1', { status: 201 })],
])("does not call a save failed on %s, and looks what became of it", async (_, res) => {
  tab = openPage();
  await tab.shows("Editors");
  const before = api.times(LIST);
  api.routes[SAVE] = res;
  expect(await save.mutate("one")).toBe(false);
  await tab.shows("idle");
  expect(save.error).toBeInstanceOf(UnclearSaveError);
  await until(() => expect(api.times(LIST)).toBe(before + 1));
});

it("does not report an error in onSuccess as a failed save", async () => {
  api.routes[SAVE] = () => Response.json({}, { status: 201 });
  const report = vi.fn();
  vi.stubGlobal("reportError", report);
  const bug = new Error("a bug in the screen");
  tab = openPage({
    onSuccess: () => {
      throw bug;
    },
  });
  await tab.shows("ready");
  expect(await save.mutate("one")).toBe(true);
  await tab.shows("idle · ready · fine");
  expect(report).toHaveBeenCalledWith(bug);
});

it("does not run onSuccess once the page is left, but still asks again", async () => {
  const onSuccess = vi.fn();
  tab = openPage({ onSuccess });
  await tab.shows("Editors");
  const saved = save.mutate("one");
  await tab.shows("saving");
  tab.close();
  answer(Response.json({}, { status: 201 }));
  // Whatever is on screen now has nothing to do with it.
  expect(await saved).toBe(false);
  expect(onSuccess).not.toHaveBeenCalled();
  await until(() => expect(tab.cache.getQueryState(["groups", "list"])?.isInvalidated).toBe(true));
});

it("a form that goes on to another record hears nothing of the last one", async () => {
  const onSuccess = vi.fn();
  tab = openPage({ onSuccess });
  await tab.shows("Editors");
  save.begin("1");
  const before = api.times(LIST);
  const first = save.mutate("one");
  await tab.shows("saving");
  const answerFirst = answer;
  // The same record again, such as a dialog closed and opened: still being saved.
  save.begin("1");
  await tab.shows("saving");
  save.begin("2");
  await tab.shows("idle · ready · fine");
  // It can be saved at once, although the first is still running.
  const second = save.mutate("two");
  await tab.shows("saving");
  answerFirst(Response.json({}, { status: 422 }));
  expect(await first).toBe(false);
  await tab.shows("saving · ready · fine");
  answer(Response.json({}));
  expect(await second).toBe(true);
  expect(onSuccess).toHaveBeenCalledOnce();
  expect(onSuccess).toHaveBeenCalledWith({}, "two");
  await until(() => expect(api.times(LIST)).toBeGreaterThan(before));
});

it("the late answer of the last record still refreshes the lists", async () => {
  const onSuccess = vi.fn();
  tab = openPage({ onSuccess });
  await tab.shows("Editors");
  save.begin("1");
  const before = api.times(LIST);
  const first = save.mutate("one");
  await tab.shows("saving");
  save.begin("2");
  answer(Response.json({}));
  // It worked, but "then close the dialog" would close the one of the other record.
  expect(await first).toBe(false);
  await until(() => expect(api.times(LIST)).toBe(before + 1));
  expect(onSuccess).not.toHaveBeenCalled();
});

it("is answered before onSuccess, which may leave the page", async () => {
  api.routes[SAVE] = () => Response.json({});
  let seen: boolean | undefined;
  tab = openPage({ onSuccess: () => (seen = save.isPending) });
  await tab.shows("ready");
  await save.mutate("one");
  expect(seen).toBe(false);
});

it("knows when the record was read again, and when what Saved waits for was", async () => {
  api.routes[SAVE] = () => Response.json({});
  let read!: (res: Response) => void;
  tab = openPage();
  await tab.shows("Editors");
  save.begin("1");
  expect(await save.refreshed()).toBe(false);
  api.routes[LIST] = () => new Promise((done) => (read = done));
  await save.mutate("one");
  // Only the list on the page is slow, and the record is not from there.
  expect(await save.refreshed()).toBe(true);
  let isSettled = false;
  void save.settled().then(() => (isSettled = true));
  await new Promise((done) => setTimeout(done, 20));
  expect(isSettled).toBe(false);
  read(Response.json({}, { status: 403 }));
  await until(() => expect(isSettled).toBe(true));
});

it("marks every answer as old after a save, and reads only those on screen", async () => {
  api.routes[SAVE] = () => Response.json({});
  tab = openPage({ invalidates: undefined });
  await tab.shows("Editors");
  tab.cache.setQueryData(["elsewhere"], { id: "1", note: "old" });
  const before = api.times(LIST);
  await save.mutate("one");
  await until(() => expect(api.times(LIST)).toBe(before + 1));
  expect(tab.cache.getQueryState(["elsewhere"])).toMatchObject({
    isInvalidated: true,
    fetchStatus: "idle",
  });
  // Refused: nothing has changed.
  await until(() => expect(tab.cache.getQueryState(["groups", "list"])?.isInvalidated).toBe(false));
  api.routes[SAVE] = () => Response.json({}, { status: 422 });
  await save.mutate("two");
  await new Promise((done) => setTimeout(done, 20));
  expect(api.times(LIST)).toBe(before + 1);
});

it("gives up after 30 seconds without an answer, but not on a file", async () => {
  tab = openPage();
  await tab.shows("Editors");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  // A failure passes through several promises before mutate() answers.
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  try {
    const first = save.mutate("one");
    vi.advanceTimersByTime(29_000);
    await settle();
    expect(untrack(() => save.isPending)).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(await first).toBe(false);
    flush();
    expect(untrack(() => save.error)).toBeInstanceOf(UnclearSaveError);
    // It took too long. Nobody said that there is no connection.
    expect(untrack(() => save.error)!.cause).toBeInstanceOf(NoAnswerError);
    let isOver = false;
    const upload = save as unknown as ApiMutation<{ file: File }>;
    void upload.mutate({ file: new File(["x"], "a.pdf") }).then(() => (isOver = true));
    vi.advanceTimersByTime(300_000);
    await settle();
    expect(isOver).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it.each(["1", undefined, "new member 1"])("takes %s to be edited", async (record) => {
  tab = openPage();
  await tab.shows("Editors");
  expect(() => save.begin(record)).not.toThrow();
});

it("refuses a record that no answer holds, and says what to do", async () => {
  tab = openPage();
  await tab.shows("Editors");
  expect(() => save.begin("3", { id: "3" })).toThrow(/No loaded.*id "3".*add that in queryFn/);
});

it("refuses an object with the id of a record that is only in a list", async () => {
  tab = openPage();
  await tab.shows("Editors");
  tab.cache.setQueryData(["staff"], { items: [{ id: "7", name: "Rina", note: "100" }] });
  expect(() => save.begin("7", { id: "7" })).toThrow(/id "7", and this is not it/);
  // The row itself, also when it is just being read again with other values, or
  // has more than the page read.
  expect(() => save.begin("7", { id: "7", name: "Rina", note: "90", more: 1 })).not.toThrow();
});

it("says so when a second, different change is dropped", async () => {
  tab = openPage();
  await tab.shows("ready");
  const first = save.mutate("one");
  await tab.shows("saving");
  expect(await save.mutate("two")).toBe(false);
  await tab.shows("another change was still being saved");
  expect(save.error).toBeInstanceOf(NotSentError);
  answer(Response.json({}));
  expect(await first).toBe(true);
  expect(api.times(SAVE)).toBe(1);
});

it("sends nothing without a session", async () => {
  api.cookie = undefined;
  tab = openPage();
  await tab.shows("signed-out · no list · idle · blocked");
  expect(await save.mutate("one")).toBe(false);
  expect(api.times(SAVE)).toBe(0);
});

it("says of what can be done twice only that it failed", async () => {
  api.fail(SAVE, 503);
  tab = openPage();
  await tab.shows("Editors");
  await save.mutate("x");
  expect(save.error).toBeInstanceOf(UnclearSaveError);
  tab.close();
  tab = openPage({ isRepeatable: true });
  await tab.shows("Editors");
  await save.mutate("x");
  expect(save.error).toBeInstanceOf(ApiError);
});

it("sends what a guest may without a session, once nobody is known to have one", async () => {
  api.cookie = undefined;
  let known!: (res: Response) => void;
  api.routes["POST /v1/auth/refresh"] = () => new Promise((resolve) => (known = resolve));
  api.routes["POST /v1/auth/forgot-password"] = () => new Response(null, { status: 202 });
  tab = openPage({
    isForGuests: true,
    mutationFn: () => forgotPassword({ email: "ann@example.com" }),
  });
  await tab.shows("unknown");
  expect(await save.mutate("x")).toBe(false);
  known(Response.json({}, { status: 401 }));
  await tab.shows("signed-out · no list · idle · ready");
  expect(await save.mutate("x")).toBe(true);
  expect(api.times("POST /v1/auth/forgot-password")).toBe(1);
});

it("sends nothing while they may not, or nobody knows yet", async () => {
  api.routes[SAVE] = () => Response.json({});
  const [isPermitted, permit] = createSignal(false);
  tab = openPage({ isPermitted });
  await tab.shows("Editors · idle · blocked");
  expect(await save.mutate("one")).toBe(false);
  permit(true);
  await tab.shows("Editors · idle · ready");
  expect(await save.mutate("one")).toBe(true);
  expect(api.times(SAVE)).toBe(1);
});

it("asks what somebody may do again when a save is refused", async () => {
  tab = openPage();
  await tab.shows("Editors");
  await until(() => expect(api.times("GET /v1/me")).toBe(1));
  api.fail(SAVE, 403, { code: "insufficient_permissions" });
  expect(await save.mutate("one")).toBe(false);
  await until(() => expect(api.times("GET /v1/me")).toBe(2));
});

it("ends the session when a save is refused because the account is disabled (ACC-7)", async () => {
  tab = openPage();
  await tab.shows("signed-in · Editors · idle · ready");
  api.fail(SAVE, 403, { code: "account_disabled" });
  expect(await save.mutate("one")).toBe(false);
  await tab.shows("signed-out · no list");
});
