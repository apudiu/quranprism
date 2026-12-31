import { Confirm, Menu as Actions, Sheet } from "@qp/ui/overlay";
import { createRouter, useBeforeLeave, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createSignal, flush, lazy, untrack } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { guardLeave, toHeading, useMenu } from "~/lib/menu";
import { fakeBrowser, signedInAs, onScreen, openTab, until, type Tab } from "~/lib/testing";

let tab: Tab;
let go: ReturnType<typeof useNavigate>;
let isTyped: boolean;
/** Somebody answered "Leave", and nobody is asked again. */
let isForced: boolean;
let asked: number;

function Menu(props: { name: string }) {
  const menu = useMenu();
  let button!: HTMLButtonElement;
  return (
    <>
      <button
        ref={button}
        aria-haspopup="dialog"
        onClick={() => (menu.isOpen() ? menu.close() : menu.open())}
      >
        {props.name}
      </button>
      <Show when={menu.isOpen()}>
        <div role="dialog" onClick={(e) => e.target.closest("a") && menu.go()}>
          {props.name} is open <a href="/two">to two</a> <a href="/one">to one</a>
        </div>
      </Show>
    </>
  );
}

const [isSaving, setSaving] = createSignal(false);
/** The sheet of details stands beside a list, which stays in use. */
const [isBeside, setBeside] = createSignal(false);
/** What the form in the sheet of details says of itself, as every form of the app does. */
const [risk, setRisk] = createSignal<"typed" | "saving">();
let askedInForm: number;

/** As a form of the kit: it asks before another page takes its place. */
function Typing() {
  const [leave, setLeave] = createSignal<{ go: () => void } | null>(null);
  guardLeave(
    () => untrack(risk) !== undefined,
    (go) => {
      askedInForm++;
      setLeave({ go });
    },
  );
  return (
    <>
      <form
        data-unsaved={risk() === "typed" ? "" : undefined}
        data-saving={risk() === "saving" ? "" : undefined}
      >
        <input aria-label="time" />
        <a href="/two">the whole month</a>
        <a href="/late">a late page</a>
      </form>
      <Confirm
        open={leave() !== null}
        onOpenChange={() => setLeave(null)}
        title="Leave the form?"
        text="What was typed is lost."
        action="Leave it"
        cancel="Stay in it"
        onConfirm={() => untrack(leave)?.go()}
      />
    </>
  );
}

/** A sheet of a page, from which a question and a list of actions open. */
function Details() {
  const sheet = useMenu();
  const [isAsking, setAsking] = createSignal(false);
  return (
    <>
      <button aria-haspopup="dialog" onClick={sheet.open}>
        details
      </button>
      <Sheet
        open={sheet.isOpen()}
        onOpenChange={(o) => !o && sheet.close()}
        title="The details"
        beside={isBeside() ? "ann" : undefined}
      >
        <button onClick={() => setAsking(true)}>lock</button>
        <Typing />
        <Actions label="actions" items={[{ label: "copy", onSelect: () => undefined }]} />
        <Confirm
          open={isAsking()}
          onOpenChange={setAsking}
          title="Lock it?"
          text="It cannot be changed then."
          action="Lock it"
          save={{ isPending: isSaving(), isBlocked: false }}
          onConfirm={() => false}
        />
      </Sheet>
    </>
  );
}

function Frame(props: { children?: JSX.Element }) {
  go = useNavigate();
  // Before the menus, as a form that asks may be.
  useBeforeLeave((e) => {
    if (!isForced) return;
    e.preventDefault();
    e.retry(true);
  });
  return (
    <div onFocusIn={toHeading}>
      <Menu name="more" />
      <Menu name="bell" />
      <Details />
      {props.children}
    </div>
  );
}

function Page(props: { name: string }) {
  useBeforeLeave((e) => {
    if (e.defaultPrevented || !isTyped) return;
    asked++;
    e.preventDefault();
  });
  return <h1 tabindex="-1">page {props.name}</h1>;
}

/** Time for what should not happen. What should is waited for: a busy machine takes longer. */
const settle = () => new Promise((r) => setTimeout(r, 60));

/** A page with a script of its own, which is not here yet. */
const lateOne = () =>
  lazy(async () => {
    await new Promise((r) => setTimeout(r, 30));
    return { default: () => <Page name="late" /> };
  });

let steps = 0;
// Before the menu, which keeps its own steps from everybody after it.
window.addEventListener("popstate", () => steps++, { capture: true });
/** A step in the history, until the browser has taken it. */
const step = async (by: number): Promise<void> => {
  const before = steps;
  history.go(by);
  await until(() => expect(steps).toBeGreaterThan(before));
  await settle();
};

function load(): void {
  const Router = createRouter({
    routes: [
      ...["zero", "one", "two"].map((name) => ({
        path: `/${name}`,
        component: () => <Page name={name} />,
      })),
      { path: "/late", component: lateOne() },
    ],
  });
  tab = openTab(() => <Router>{(props) => <Frame>{props.children}</Frame>}</Router>);
}

beforeEach(async () => {
  fakeBrowser();
  // Without a session the page is hidden, on its way to the sign-in page.
  signedInAs("ann");
  isTyped = false;
  isForced = false;
  setSaving(false);
  setRisk(undefined);
  setBeside(false);
  asked = 0;
  askedInForm = 0;
  history.pushState(null, "", "/zero");
  history.pushState(null, "", "/one");
  load();
  await tab.shows("page one");
});

afterEach(async () => {
  tab.close();
  // What was still open takes its entries with it.
  await settle();
  vi.unstubAllGlobals();
});

const press = async (text: string): Promise<void> => {
  const el = await until(() => {
    const all = [...document.querySelectorAll<HTMLElement>("button, a, [role=menuitem]")];
    const found = all.find((el) => el.textContent === text);
    expect(found, text).toBeDefined();
    return found!;
  });
  // A browser does that first, and click() does not.
  el.focus();
  el.click();
  await settle();
};
const back = () => step(-1);
const text = () => tab.root.textContent;
const shows = (what: string) => tab.shows(what);
const hides = (what: string) => until(() => expect(text()).not.toContain(what));
const entry = () => (history.state as { _menu?: number } | null)?._menu ?? 0;
/** On which entry of a menu the browser is; 0 is the page. */
const isAt = (n: number) => until(() => expect(entry()).toBe(n));
const box = (role: string) =>
  document.querySelector(`[role=${role}]:not([data-closed])`)?.textContent ?? "";
/** There, and with the focus in it: a list that is still loading gives way to a focus elsewhere. */
const opens = (role: string) =>
  until(() => {
    expect(box(role)).not.toBe("");
    expect(document.activeElement?.closest(`[role=${role}]`)).toBeTruthy();
  });
const closes = (role: string) => until(() => expect(box(role)).toBe(""));

it("closes on Back on a phone, and the page stays", async () => {
  onScreen("phone");
  await press("more");
  await shows("more is open");
  await back();
  await hides("is open");
  await shows("page one");
  await back();
  await shows("page zero");
});

it("leaves nothing in the history when it is closed in another way", async () => {
  onScreen("phone");
  await press("more");
  await press("more");
  await hides("is open");
  await isAt(0);
  await back();
  await shows("page zero");
});

it("leads to another page, from which one Back leads to where one was", async () => {
  onScreen("phone");
  await press("more");
  await press("to two");
  await shows("page two");
  await hides("is open");
  await back();
  await shows("page one");
  await isAt(0);
  await back();
  await shows("page zero");
});

it("waits with another page until the browser has taken its entry away", async () => {
  onScreen("phone");
  // Chrome takes longer for it than the router for a page it has already.
  const real = history.go.bind(history);
  const slow = vi
    .spyOn(history, "go")
    .mockImplementation((by) => void setTimeout(() => real(by), 80));
  await press("more");
  await press("to two");
  await tab.shows("page two");
  await new Promise((r) => setTimeout(r, 150));
  slow.mockRestore();
  await shows("page two");
  await back();
  await shows("page one");
  await back();
  await shows("page zero");
});

it("goes from one menu to the other", async () => {
  onScreen("phone");
  await press("more");
  await press("bell");
  await shows("bell is open");
  await hides("more is open");
  await back();
  await hides("is open");
  await shows("page one");
  await back();
  await shows("page zero");
});

it("does not get stuck on its entry after Forward", async () => {
  onScreen("phone");
  await press("more");
  await back();
  await step(1);
  await isAt(0);
  await shows("page one");
  await back();
  await shows("page zero");
});

it("asks once about what was typed on the page, and stays", async () => {
  onScreen("phone");
  isTyped = true;
  await press("more");
  await press("to two");
  await until(() => expect(asked).toBe(1));
  await shows("page one");
  await isAt(0);
});

it("closes when the page changes behind it", async () => {
  onScreen("phone");
  await press("more");
  go("/two");
  await settle();
  await shows("page two");
  await hides("is open");
  await back();
  await shows("page one");
});

it("is not in the way of Back on a desktop, which leaves the page and closes it", async () => {
  await press("more");
  await isAt(0);
  await back();
  await shows("page zero");
  await hides("is open");
});

it("puts the focus on the page after a link, also to the page that is open", async () => {
  await press("more");
  await press("to one");
  tab.root.querySelector("button")!.focus();
  expect(document.activeElement?.tagName).toBe("H1");
  // And on the button when it was only closed.
  tab.root.querySelector("button")!.focus();
  expect(document.activeElement?.tagName).toBe("BUTTON");
});

it("closes only what is on top on Back: the question, then the sheet, then the page", async () => {
  onScreen("phone");
  await press("details");
  await opens("dialog");
  await press("lock");
  await opens("alertdialog");
  await isAt(2);
  await back();
  await closes("alertdialog");
  expect(box("dialog")).toContain("The details");
  await isAt(1);
  await until(() => expect(document.activeElement?.textContent).toBe("lock"));

  await back();
  await closes("dialog");
  await isAt(0);
  await shows("page one");
  await back();
  await shows("page zero");
});

it("closes a list of actions over a sheet, and leaves no entry when one is chosen", async () => {
  onScreen("phone");
  await press("details");
  await opens("dialog");
  await press("actions");
  await opens("menu");
  await back();
  await closes("menu");
  expect(box("dialog")).toContain("The details");

  await press("lock");
  await opens("alertdialog");
  await press("Cancel");
  await closes("alertdialog");
  await isAt(1);
  await back();
  await closes("dialog");
  await back();
  await shows("page zero");
});

it("keeps a question that is being saved, with its entry", async () => {
  onScreen("phone");
  await press("details");
  await opens("dialog");
  await press("lock");
  await opens("alertdialog");
  setSaving(true);
  await settle();
  await back();
  await isAt(2);
  expect(box("alertdialog")).toContain("Lock it?");
  // Its entries leave with it, and not in the middle of the next test.
  tab.close();
  await isAt(0);
});

it("asks before Back throws away what was typed in a sheet, as Escape does", async () => {
  onScreen("phone");
  await press("details");
  await opens("dialog");
  setRisk("typed");
  await settle();
  await back();
  await opens("alertdialog");
  expect(box("alertdialog")).toContain("Leave without saving?");
  expect(box("dialog")).toContain("The details");
  // The question has an entry too: Back answers it with Stay.
  await isAt(2);
  await back();
  await closes("alertdialog");
  expect(box("dialog")).toContain("The details");
  await isAt(1);

  await back();
  await opens("alertdialog");
  await press("Leave");
  await closes("dialog");
  await isAt(0);
  await shows("page one");
  await back();
  await shows("page zero");
});

it("asks before another menu takes the place of a sheet with something typed", async () => {
  // Beside a list the sheet leaves the page in use, so the bell can be pressed.
  setBeside(true);
  const button = (name: string) =>
    [...tab.root.querySelectorAll<HTMLElement>("button[aria-haspopup]")].find(
      (b) => b.textContent === name,
    )!;
  button("details").click();
  await until(() => expect(document.body.textContent).toContain("The details"));
  setRisk("typed");
  await settle();
  // By keyboard the click comes while Enter is still down.
  button("bell").focus();
  button("bell").dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }),
  );
  button("bell").click();
  await until(() => expect(document.querySelector("[role=alertdialog]")).not.toBeNull());
  expect(document.body.textContent).toContain("The details");
  expect(document.body.textContent).not.toContain("bell is open");
});

it("closes at once when what was typed is saved or gone", async () => {
  onScreen("phone");
  await press("details");
  await opens("dialog");
  setRisk("typed");
  await settle();
  setRisk(undefined);
  await settle();
  await back();
  await closes("dialog");
  expect(box("alertdialog")).toBe("");
  await isAt(0);
});

it("does not go on Back while something in it is being saved, so that a failure is seen", async () => {
  onScreen("phone");
  await press("details");
  await opens("dialog");
  setRisk("saving");
  await settle();
  await back();
  await opens("alertdialog");
  expect(box("dialog")).toContain("The details");
  // It failed: what was typed is still there, and so is what the form says about it.
  setRisk("typed");
  await press("Stay");
  await closes("alertdialog");
  expect(box("dialog")).toContain("The details");
  await isAt(1);
});

it("lets the form in a sheet ask when a link in the sheet leads to another page", async () => {
  onScreen("phone");
  await press("details");
  await opens("dialog");
  setRisk("typed");
  await settle();
  await press("the whole month");
  await opens("alertdialog");
  expect(askedInForm).toBe(1);
  await press("Stay in it");
  await closes("alertdialog");
  expect(box("dialog")).toContain("The details");
  await shows("page one");
  await isAt(1);
  setRisk(undefined);
  await settle();
  await press("the whole month");
  await shows("page two");
  await closes("dialog");
  await back();
  await shows("page one");
  await isAt(0);
});

it.each<[string, "typed" | "saving"]>([
  ["typed", "typed"],
  ["being saved", "saving"],
])(
  "leads to the other page after Leave, where the address and Back are right: %s",
  async (_, what) => {
    const real = history.go.bind(history);
    const slow = vi
      .spyOn(history, "go")
      .mockImplementation((by) => void setTimeout(() => real(by), 80));
    onScreen("phone");
    await press("details");
    await opens("dialog");
    setRisk(what);
    await settle();
    await press("a late page");
    await opens("alertdialog");
    await press("Leave it");
    await shows("page late");
    // Not only for a moment: a step back that is still on its way would take the page away.
    await new Promise((r) => setTimeout(r, 200));
    slow.mockRestore();
    expect(location.pathname).toBe("/late");
    await shows("page late");
    await closes("dialog");
    await isAt(0);
    await back();
    await shows("page one");
    expect(location.pathname).toBe("/one");
    await back();
    await shows("page zero");
  },
);

it("takes no notice of what was typed on the page behind a menu", async () => {
  onScreen("phone");
  const form = document.createElement("form");
  form.dataset.unsaved = "";
  document.body.append(form);
  await press("more");
  await back();
  await hides("is open");
  form.remove();
  await isAt(0);
});

it("takes no notice of what was typed in a dialog that a menu covers", async () => {
  onScreen("phone");
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.innerHTML = "<form data-unsaved></form>";
  document.body.append(dialog);
  await press("more");
  await back();
  await hides("is open");
  dialog.remove();
  await isAt(0);
});

it("closes on Back while a box with something typed is on its way out over it", async () => {
  onScreen("phone");
  await press("more");
  // Answered with "Leave": it is there until it has faded.
  const leaving = document.createElement("div");
  leaving.setAttribute("role", "dialog");
  leaving.dataset.closed = "";
  leaving.innerHTML = "<form data-unsaved></form>";
  document.body.append(leaving);
  await back();
  await hides("is open");
  leaving.remove();
  await isAt(0);
});

it("has an entry again when it is opened while the last one leaves", async () => {
  onScreen("phone");
  await press("more");
  const button = [...document.querySelectorAll("button")].find((b) => b.textContent === "more")!;
  const before = steps;
  button.click();
  flush();
  button.click();
  await shows("more is open");
  // Until the last one is gone, it is the one that would be seen here.
  await until(() => expect(steps).toBeGreaterThan(before));
  await isAt(1);
  await back();
  await hides("is open");
  await shows("page one");
  await back();
  await shows("page zero");
});

it("leads back right when the page changed without waiting for the entry", async () => {
  onScreen("phone");
  await press("more");
  isForced = true;
  go("/two");
  await settle();
  isForced = false;
  await shows("page two");
  await hides("is open");
  // A menu there gets an entry of its own.
  await press("more");
  await isAt(1);
  await back();
  await shows("page two");
  // The one of before is under the page now, and nobody has to stop on it.
  await back();
  await settle();
  await shows("page one");
  await isAt(0);
  await press("more");
  await back();
  await shows("page one");
  await back();
  await shows("page zero");
});

it("sends the focus to the heading however long the menu takes to close", async () => {
  const button = tab.root.querySelector("button")!;
  await press("more");
  await press("to one");
  await new Promise((r) => setTimeout(r, 1_100));
  button.focus();
  expect(document.activeElement?.tagName).toBe("H1");
});

it.each(["pointerdown", "keydown"])(
  "leaves the focus alone once the person does something else: %s",
  async (type) => {
    const button = tab.root.querySelector("button")!;
    await press("more");
    await press("to one");
    // The button of the menu again, right after the link.
    button.dispatchEvent(new Event(type, { bubbles: true }));
    button.focus();
    expect(document.activeElement).toBe(button);
    button.click();
    await vi.waitFor(() => expect(text()).toContain("more is open"));
    expect(document.activeElement).toBe(button);
  },
);

it("keeps no entry when the page is loaded again while a menu is open", async () => {
  onScreen("phone");
  await press("more");
  // A page load runs nothing of the old page.
  const address = history.state as object;
  tab.close();
  await settle();
  history.pushState(address, "", "/one");
  await isAt(1);
  load();
  await tab.shows("page one");
  await isAt(0);
  await press("bell");
  await isAt(1);
  await back();
  await shows("page one");
});
