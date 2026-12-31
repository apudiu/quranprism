// One address, one component, another person: what a form, a query and a save do
// together when the record under them changes.
import { createGroup, listGroups } from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { Field, Form, SaveBar } from "@qp/ui/form";
import { createRouter, useParams } from "@solidjs/router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useApiMutation } from "~/lib/api-mutation";
import {
  fakeBrowser,
  listOf,
  openTab,
  signedInAs,
  until,
  type FakeAPI,
  type Tab,
} from "~/lib/testing";

let api: FakeAPI;
let tab: Tab;
/** Every save: whose, and what. */
let sent: { id: string; pay: unknown }[];
let answer: (res: Response) => void;
/** Something else that the page reads. */
let people: () => Promise<unknown>;
const onSuccess = vi.fn();
let submitted: unknown;
let result: Promise<boolean>;
/** What the page says that its save changes. */
let invalidates: (id: string) => unknown[][];
const PEOPLE: Record<string, string> = { "1": "10000", "2": "20000" };

function Person() {
  const params = useParams();
  const person = useApiQuery(() => {
    const id = params.id ?? "";
    // The tests have no such endpoint: the groups stand in for it.
    return {
      queryKey: ["person", id],
      queryFn: async () => {
        await listGroups();
        return { id, pay: PEOPLE[id] };
      },
    };
  });
  useApiQuery(() => ({ queryKey: ["people"], queryFn: () => people() }));
  const save = useApiMutation({
    mutationFn: (body: { id: string; pay: unknown }) => {
      sent.push(body);
      return createGroup({ name: body.id });
    },
    invalidates: ({ id }) => invalidates(id),
    onSuccess,
  });
  return (
    <>
      <a href="/people/1">One</a>
      <a href="/people/2">Two</a>
      <Form
        record={person.data}
        save={save}
        onSubmit={(fields, record) => {
          submitted = record;
          return (result = save.mutate({ id: record.id, pay: fields.get("pay") }));
        }}
      >
        <Field name="pay" label="Pay" defaultValue={person.data?.pay} />
        <SaveBar />
      </Form>
    </>
  );
}

beforeEach(async () => {
  api = fakeBrowser();
  sent = [];
  PEOPLE["1"] = "10000";
  people = () => Promise.resolve({ count: 2 });
  invalidates = (id) => [["person", id]];
  onSuccess.mockClear();
  signedInAs("ann");
  history.replaceState(null, "", "/people/1");
  api.routes["GET /v1/admin/groups"] = () => listOf([]);
  api.routes["POST /v1/admin/groups"] = () => new Promise((done) => (answer = done));
  const Router = createRouter({ routes: [{ path: "/people/:id", component: Person }] });
  tab = openTab(() => <Router>{(props) => <>{props.children}</>}</Router>);
  await until(() => expect(pay().value).toBe("10000"));
});

afterEach(() => tab.close());

const pay = () => tab.root.querySelector<HTMLInputElement>("[name=pay]")!;
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === name);
const type = (text: string) => {
  pay().value = text;
  pay().dispatchEvent(new InputEvent("input", { bubbles: true }));
};
/** The question that is open. */
const asked = () =>
  document.querySelector("[role=alertdialog]:not([data-closed])")?.textContent ?? "";
const send = () => tab.root.querySelector("form")!.requestSubmit();

const link = (name: string) =>
  [...tab.root.querySelectorAll("a")].find((a) => a.textContent === name)!;
const isHeld = () => tab.root.querySelector("form")!.hasAttribute("inert");
const readAgain = () => tab.cache.invalidateQueries({ queryKey: ["person"] });

async function toTwoClean() {
  link("Two").click();
  await until(() => expect(pay().value).toBe("20000"));
}

async function toTwo() {
  link("Two").click();
  await until(() => expect(button("Leave")).toBeTruthy());
  button("Leave")!.click();
  await until(() => expect(pay().value).toBe("20000"));
}

it("what was typed for One is not saved for Two", async () => {
  type("999999");
  await until(() => expect(tab.root.querySelector("form[data-unsaved]")).toBeTruthy());
  await toTwo();
  type("20001");
  send();
  await until(() => expect(sent).toEqual([{ id: "2", pay: "20001" }]));
});

it("a refusal for One is not shown for Two", async () => {
  api.routes["POST /v1/admin/groups"] = () =>
    Response.json(
      { errors: [{ location: "body.pay", message: "Too high for One." }] },
      { status: 422 },
    );
  type("999999");
  send();
  await tab.shows("Too high for One.");
  await toTwo();
  expect(tab.root.textContent).not.toContain("Too high");
});

it("an answer for One leaves Two alone, and Two can be saved meanwhile", async () => {
  type("999999");
  send();
  await until(() => expect(sent).toHaveLength(1));
  await toTwo();
  const answerOne = answer;
  type("20001");
  send();
  await until(() => expect(sent[1]).toEqual({ id: "2", pay: "20001" }));
  expect(sent).toHaveLength(2);
  answerOne(Response.json({}));
  await new Promise((done) => setTimeout(done, 30));
  expect(pay().value).toBe("20001");
  expect(tab.root.querySelector("form[data-saving]")).toBeTruthy();
  expect(onSuccess).not.toHaveBeenCalled();
  PEOPLE["2"] = "20001";
  answer(Response.json({}));
  await tab.shows("Saved");
  expect(onSuccess).toHaveBeenCalledOnce();
  expect(pay().value).toBe("20001");
  PEOPLE["2"] = "20000";
});

it.each([
  ["goes away once the save has worked", {}, 200, null],
  ["asks about what was typed once the save has failed", {}, 500, "Leave without saving?"],
])("the question whether to leave during a save %s", async (_, body, status, title) => {
  type("11111");
  send();
  await until(() => expect(sent).toHaveLength(1));
  link("Two").click();
  await until(() => expect(asked()).toContain("Leave while this is being saved?"));
  if (status === 200) PEOPLE["1"] = "11111";
  answer(Response.json(body, { status }));
  await until(() => expect(asked()).not.toContain("Leave while this is being saved?"));
  if (title === null) await until(() => expect(asked()).toBe(""));
  else expect(asked()).toContain(title);
  expect(pay().value).toBe("11111");
  if (title === null) return;
  button("Leave")!.click();
  await until(() => expect(pay().value).toBe("20000"));
});

it("shows what the API made of it: nothing, when it kept the old value", async () => {
  type("10,000");
  send();
  await until(() => expect(sent).toHaveLength(1));
  answer(Response.json({}));
  await until(() => expect(pay().value).toBe("10000"));
  expect(tab.root.querySelector("form[data-unsaved]")).toBeNull();
});

it.each([
  ["a fault", {}, 500, "Something went wrong"],
  ["a refusal", { errors: [{ location: "body.pay", message: "Too high." }] }, 422, "Too high."],
])("%s stays in sight when the record is read again", async (_, body, status, text) => {
  api.routes["POST /v1/admin/groups"] = () => Response.json(body, { status });
  type("999999");
  send();
  await tab.shows(text);
  // After a fault it is read again at once, because the save may have worked.
  await readAgain();
  await new Promise((done) => setTimeout(done, 30));
  expect(tab.root.textContent).toContain(text);
  expect(pay().value).toBe("999999");
});

it("a record whose save is running can be seen and not changed, until it was read again", async () => {
  type("11111");
  send();
  await until(() => expect(sent).toHaveLength(1));
  const answerOne = answer;
  await toTwo();
  expect(isHeld()).toBe(false);
  link("One").click();
  await until(() => expect(isHeld()).toBe(true));
  expect(pay().value).toBe("10000");
  send();
  await new Promise((done) => setTimeout(done, 30));
  expect(sent).toHaveLength(1);
  // Answered, and what it changed is still on its way.
  let read!: (res: Response) => void;
  api.routes["GET /v1/admin/groups"] = () => new Promise((done) => (read = done));
  PEOPLE["1"] = "11111";
  answerOne(Response.json({}));
  await until(() => expect(read).toBeTruthy());
  await new Promise((done) => setTimeout(done, 30));
  expect(isHeld()).toBe(true);
  read(listOf([]));
  await until(() => expect(isHeld()).toBe(false));
  expect(pay().value).toBe("11111");
});

it("a save that is answered while someone is elsewhere still holds the record until it is read", async () => {
  type("11111");
  send();
  await until(() => expect(sent).toHaveLength(1));
  const answerOne = answer;
  await toTwo();
  let read!: (res: Response) => void;
  api.routes["GET /v1/admin/groups"] = () => new Promise((done) => (read = done));
  answerOne(Response.json({}));
  await new Promise((done) => setTimeout(done, 30));
  PEOPLE["1"] = "11111";
  link("One").click();
  // From the cache, and old.
  await until(() => expect(pay().value).toBe("10000"));
  await until(() => expect(isHeld()).toBe(true));
  read(listOf([]));
  await until(() => expect(pay().value).toBe("11111"));
  await until(() => expect(isHeld()).toBe(false));
});

it("a refused save holds nothing", async () => {
  type("11111");
  send();
  await until(() => expect(sent).toHaveLength(1));
  const answerOne = answer;
  await toTwo();
  link("One").click();
  await until(() => expect(isHeld()).toBe(true));
  answerOne(Response.json({}, { status: 422 }));
  await until(() => expect(isHeld()).toBe(false));
});

it.each([
  ["nothing on the page", () => [["payslips"]]],
  ["nothing at all", () => []],
])("invalidates that name %s bring no old value back", async (_, keys) => {
  invalidates = keys;
  type("11111");
  send();
  await until(() => expect(sent).toHaveLength(1));
  // The API makes something else of it.
  PEOPLE["1"] = "11112";
  answer(Response.json({}));
  await until(() => expect(pay().value).toBe("11112"));
  await until(() => expect(tab.root.textContent).toContain("Saved"));
  await toTwoClean();
  link("One").click();
  await until(() => expect(pay().value).toBe("11112"));
});

/** Leaves One and changes it elsewhere: the page has it from before. */
async function oldOne(reading: () => Response | Promise<Response>) {
  await toTwoClean();
  PEOPLE["1"] = "12000";
  api.routes["GET /v1/admin/groups"] = reading;
  await tab.cache.invalidateQueries({ refetchType: "none" });
}

it("a record from the cache that may be old is held until it was read again", async () => {
  let read!: (res: Response) => void;
  await oldOne(() => new Promise((done) => (read = done)));
  link("One").click();
  await until(() => expect(isHeld()).toBe(true));
  expect(pay().value).toBe("10000");
  expect(tab.root.textContent).toContain("Checking for changes.");
  read(listOf([]));
  await until(() => expect(isHeld()).toBe(false));
  expect(pay().value).toBe("12000");
});

it("says that it could not be read again, and tries again when asked", async () => {
  await oldOne(() => Response.json({}, { status: 403 }));
  link("One").click();
  await until(() => expect(tab.root.textContent).toContain("This could not be read again."));
  expect(tab.root.textContent).not.toContain("still being saved");
  expect(isHeld()).toBe(true);
  api.routes["GET /v1/admin/groups"] = () => listOf([]);
  button("Try again")!.click();
  await until(() => expect(isHeld()).toBe(false));
  expect(pay().value).toBe("12000");
  expect(tab.root.textContent).not.toContain("could not be read again");
});

it("queries that are not on screen hold nothing", async () => {
  tab.cache.setQueryData(["elsewhere"], { id: "1", pay: "1" });
  type("11111");
  send();
  await until(() => expect(sent).toHaveLength(1));
  PEOPLE["1"] = "11111";
  answer(Response.json({}));
  await until(() => expect(tab.root.textContent).toContain("Saved"));
  await toTwoClean();
  link("One").click();
  await until(() => expect(pay().value).toBe("11111"));
  await until(() => expect(isHeld()).toBe(false));
  expect(tab.cache.getQueryState(["elsewhere"])?.isInvalidated).toBe(true);
});

it.each([
  ["is still being read again", () => new Promise<never>(() => undefined)],
  ["could not be read again", () => Promise.reject(new Error("no"))],
])("goes on to the next record while something else on the page %s", async (_, answers) => {
  tab.cache.setDefaultOptions({ queries: { retry: false } });
  people = answers;
  void tab.cache.invalidateQueries({ queryKey: ["people"] });
  await until(() => expect(tab.cache.getQueryState(["people"])?.isInvalidated).toBe(true));
  const queries = tab.cache.getQueryCache();
  const notify = queries.notify.bind(queries);
  let events = 0;
  // Ends what would go on for ever, and take all the memory there is.
  queries.notify = (event) => void (++events < 500 && notify(event));
  await toTwoClean();
  expect(events).toBeLessThan(500);
  expect(isHeld()).toBe(false);
});

/** Something else on the page is saved, and One is read again, slowly. */
function savedElsewhere(): (res: Response) => Promise<void> {
  let read: ((res: Response) => void) | undefined;
  api.routes["GET /v1/admin/groups"] = () => new Promise((done) => (read = done));
  void tab.cache.invalidateQueries();
  return async (res) => {
    await until(() => expect(read).toBeTruthy());
    read!(res);
  };
}

it("an open form keeps the focus and takes text while it is read again, and Save waits", async () => {
  await new Promise((done) => setTimeout(done, 20));
  pay().focus();
  const read = savedElsewhere();
  await new Promise((done) => setTimeout(done, 20));
  expect(isHeld()).toBe(false);
  expect(document.activeElement).toBe(pay());
  type("33333");
  send();
  await new Promise((done) => setTimeout(done, 20));
  expect(sent).toHaveLength(0);
  expect(tab.root.querySelector("[type=submit]")!.getAttribute("aria-disabled")).toBe("true");
  await read(listOf([]));
  await until(() => expect(sent).toEqual([{ id: "1", pay: "33333" }]));
});

it("sends nothing when the record could not be read again, and keeps the text", async () => {
  await new Promise((done) => setTimeout(done, 20));
  const read = savedElsewhere();
  type("33333");
  send();
  await read(Response.json({}, { status: 403 }));
  await until(() => expect(tab.root.textContent).toContain("This could not be read again."));
  await new Promise((done) => setTimeout(done, 20));
  expect(sent).toHaveLength(0);
  expect(isHeld()).toBe(false);
  expect(pay().value).toBe("33333");
  api.routes["GET /v1/admin/groups"] = () => listOf([]);
  send();
  await until(() => expect(sent).toHaveLength(1));
});

it("says that somebody else changed the same field, before it is sent", async () => {
  await new Promise((done) => setTimeout(done, 20));
  const read = savedElsewhere();
  PEOPLE["1"] = "12000";
  type("33333");
  send();
  await read(listOf([]));
  await until(() => expect(tab.root.textContent).toContain("This is now “12000”."));
  await new Promise((done) => setTimeout(done, 20));
  expect(sent).toHaveLength(0);
  expect(pay().value).toBe("33333");
  send();
  await until(() => expect(sent).toEqual([{ id: "1", pay: "33333" }]));
});

it("a late answer does not say that it worked to a form that went on", async () => {
  type("11111");
  send();
  await until(() => expect(sent).toHaveLength(1));
  const mine = result;
  const answerOne = answer;
  await toTwo();
  answerOne(Response.json({}));
  expect(await mine).toBe(false);
});

it("onSubmit has the record it was opened for, whatever the page shows by then", async () => {
  type("11111");
  send();
  await until(() => expect(submitted).toBeTruthy());
  const mine = submitted;
  await toTwo();
  expect(mine).toEqual({ id: "1", pay: "10000" });
});
