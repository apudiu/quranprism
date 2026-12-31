import { Show, createSignal, flush } from "solid-js";
import { expect, it, onTestFinished, vi } from "vitest";

import { Checkbox, Field, Form } from "../form";
import { Button } from "../foundation/Button";
import { describedBy, press, show, type, until } from "../testing/render";
import {
  Confirm,
  Dialog,
  Menu,
  Popover,
  Sheet,
  Tabs,
  Toaster,
  clearToasts,
  showToast,
} from "./index";
import { timeToRead } from "./live/toaster";
import { whileOpen } from "./Dialog";
import { onDemand } from "./on-demand";
import { giveBack, takeFocus } from "./opener";

const idle = { isPending: false, isBlocked: false, error: null };
const gone = (selector: string) => until(() => expect(document.querySelector(selector)).toBeNull());

function opened(Box: typeof Dialog, content = () => <p>Two weeks left.</p>) {
  const [open, setOpen] = createSignal(false);
  const shown = show(() => (
    <>
      <Button onClick={() => setOpen(true)}>Open</Button>
      <Box open={open()} onOpenChange={setOpen} title="Notice period" description="Read this.">
        {content()}
      </Box>
    </>
  ));
  const button = shown.$<HTMLButtonElement>("button");
  button.focus();
  button.click();
  return { ...shown, button };
}

it.each([
  ["dialog", Dialog],
  ["sheet", Sheet],
])("a %s says its title, closes with Escape and gives the focus back", async (_, Box) => {
  const { $, button } = opened(Box);
  await until(() => expect($("[role=dialog]")).toBeTruthy());
  const box = $("[role=dialog]");
  const text = (attribute: string) =>
    document.getElementById(box.getAttribute(attribute)!)?.textContent;
  expect(text("aria-labelledby")).toBe("Notice period");
  expect(text("aria-describedby")).toBe("Read this.");
  await until(() => expect(document.activeElement).toBe(box));

  press(box, "Escape");
  await gone("[role=dialog]");
  await until(() => expect(document.activeElement).toBe(button));
});

/** jsdom lays nothing out: head and foot take this much, of a screen of that height. */
function low(screen: number, each: number): { keyboard: (height: number) => void } {
  const seen = Object.assign(new EventTarget(), { height: screen, offsetTop: 0, scale: 1 });
  vi.stubGlobal("innerHeight", screen);
  vi.stubGlobal("visualViewport", seen);
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(each);
  const bottom = document.head.appendChild(document.createElement("style"));
  bottom.textContent = "[role=dialog] { bottom: 0px }";
  onTestFinished(() => {
    vi.unstubAllGlobals();
    height.mockRestore();
    bottom.remove();
  });
  return {
    keyboard: (covers) => {
      seen.height = screen - covers;
      seen.dispatchEvent(new Event("resize"));
      flush();
    },
  };
}
const scrollsWhole = (box: Element) => box.classList.contains("overflow-y-auto");

it.each([
  ["scrolls as a whole when head and foot would leave only a strip", 640, 170, true],
  ["keeps head and foot in sight where there is room", 640, 90, false],
])("a dialog %s", async (_, screen, each, is) => {
  low(screen, each);
  const { $ } = opened(Dialog);
  await until(() => expect($("[role=dialog]")).toBeTruthy());
  window.dispatchEvent(new Event("resize"));
  flush();
  const box = $("[role=dialog]");
  expect(scrollsWhole(box)).toBe(is);
  // Never one inside the other.
  expect(box.querySelectorAll(".overflow-y-auto")).toHaveLength(is ? 0 : 1);
});

it.each([
  ["words stays under the finger that opened it", () => <p>rina@acme.test</p>, false],
  ["buttons goes under what they are about", () => <Button>Save</Button>, true],
])("on a low screen a foot of %s", async (_, foot, is) => {
  low(640, 170);
  const { $ } = show(() => (
    <Dialog open onOpenChange={() => undefined} title="Menu" footer={foot()}>
      <p>Two weeks left.</p>
    </Dialog>
  ));
  await until(() => expect($("[role=dialog]")).toBeTruthy());
  window.dispatchEvent(new Event("resize"));
  flush();
  expect(scrollsWhole($("[role=dialog]"))).toBe(is);
});

it("a dialog stays above the keyboard of a phone, and is as before when that has gone", async () => {
  const { keyboard } = low(640, 90);
  const { $ } = opened(Dialog);
  await until(() => expect($("[role=dialog]")).toBeTruthy());
  const box = $("[role=dialog]");
  keyboard(300);
  expect([box.style.paddingBottom, scrollsWhole(box)]).toEqual(["300px", true]);
  keyboard(0);
  expect([box.style.paddingBottom, scrollsWhole(box)]).toEqual(["", false]);
});

it("a dialog starts in its first field, and its cross has a name", async () => {
  const { $, named } = opened(Dialog, () => (
    <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
      <Field name="reason" label="Reason" />
    </Form>
  ));
  await until(() => expect(document.activeElement).toBe($("[name=reason]")));
  named("button", "Close").click();
  await gone("[role=dialog]");
});

const twoFrames = (): Promise<void> =>
  new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 20))),
  );

/** In it as soon as it is there: until() may only look after the box has taken its focus. */
const goTo = (selector: string): Promise<HTMLInputElement> =>
  new Promise((done) => {
    const observer = new MutationObserver(() => {
      const field = document.querySelector<HTMLInputElement>(selector);
      if (!field) return;
      observer.disconnect();
      field.focus();
      done(field);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });

it.each([
  ["dialog", Dialog],
  ["sheet", Sheet],
])("a %s leaves whoever went to a field at once in it", async (_, Box) => {
  const there = goTo("[name=title]");
  opened(Box, () => (
    <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
      <Field name="name" label="Name" />
      <Field name="title" label="Title" />
    </Form>
  ));
  const title = await there;
  // The box takes its focus after the next paint, and what is typed went on in the name.
  await twoFrames();
  expect(document.activeElement).toBe(title);
});

it("a confirmation leaves whoever began to type in the field", async () => {
  const there = goTo("[role=alertdialog] input");
  asked({ typed: "December 2026" });
  const input = await there;
  await twoFrames();
  expect(document.activeElement).toBe(input);
});

function asked(props: Partial<Parameters<typeof Confirm>[0]> = {}) {
  const [open, setOpen] = createSignal(true);
  const onConfirm = vi.fn();
  const shown = show(() => (
    <Confirm
      open={open()}
      onOpenChange={setOpen}
      title="Lock December 2026?"
      text="42 recordings are ready."
      action="Lock plays run"
      onConfirm={onConfirm}
      {...props}
    />
  ));
  return { ...shown, onConfirm, open };
}

it("a confirmation starts on Cancel, and Escape cancels", async () => {
  const { $, named, onConfirm, open } = asked();
  await until(() => expect(document.activeElement).toBe(named("button", "Cancel")));
  press($("[role=alertdialog]"), "Escape");
  await until(() => expect(open()).toBe(false));
  expect(onConfirm).not.toHaveBeenCalled();
});

it("a confirmation does it once and closes", async () => {
  const { named, onConfirm, open } = asked();
  await until(() => named("button", "Lock plays run"));
  const button = named("button", "Lock plays run");
  button.click();
  button.click();
  await until(() => expect(open()).toBe(false));
  expect(onConfirm).toHaveBeenCalledOnce();
});

it("a confirmation that failed stays, and says why", async () => {
  const [error, setError] = createSignal<unknown>(null);
  const { $, named, open } = asked({
    get save() {
      return { ...idle, error: error() };
    },
    onConfirm: () => (setError("already locked"), false),
  });
  await until(() => named("button", "Lock plays run"));
  named("button", "Lock plays run").click();
  await until(() =>
    expect($("[role=alertdialog] [role=alert]").textContent).toBe("already locked"),
  );
  expect(open()).toBe(true);
});

it("what cannot be undone has to be typed, in any digits", async () => {
  const { $, named, onConfirm, open } = asked({ typed: "December 2026" });
  // The focus comes to Cancel a moment after the box, and would take it from the input.
  await until(() => expect(document.activeElement).toBe(named("button", "Cancel")));
  const input = $<HTMLInputElement>("[role=alertdialog] input");
  expect(input.labels?.[0]?.textContent).toBe("Type December 2026 to confirm");
  named("button", "Lock plays run").click();
  await until(() => expect(input.getAttribute("aria-invalid")).toBe("true"));
  expect(document.activeElement).toBe(input);
  expect(onConfirm).not.toHaveBeenCalled();
  type(input, " december ২০২৬ ");
  press(input, "Enter");
  await until(() => expect(open()).toBe(false));
  expect(onConfirm).toHaveBeenCalledOnce();
});

it("a menu opens by keyboard on its first or last entry", async () => {
  const edit = vi.fn();
  const { $, named } = show(() => (
    <Menu
      label="More"
      items={[
        { label: "Edit", onSelect: edit },
        { label: "History", href: "/history" },
        { label: "Delete", danger: true, disabled: true },
      ]}
    />
  ));
  const button = $<HTMLButtonElement>("button");
  expect(button.getAttribute("aria-expanded")).toBe("false");
  // Its list loads by itself, and takes nothing from where the person is.
  await new Promise((done) => setTimeout(done, 300));
  expect(document.activeElement).toBe(document.body);
  button.focus();
  press(button, "ArrowUp");
  await until(() => expect(document.activeElement).toBe(named("[role=menuitem]", "History")));
  expect(named("[role=menuitem]", "History").getAttribute("href")).toBe("/history");
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(document.getElementById(button.getAttribute("aria-controls")!)).toBe($("[role=menu]"));
  expect($("[role=menu]").getAttribute("aria-label")).toBe("More");

  press(document.activeElement!, "Escape");
  await gone("[role=menu]");
  await until(() => expect(document.activeElement).toBe(button));

  press(button, "ArrowDown");
  await until(() => expect(document.activeElement).toBe(named("[role=menuitem]", "Edit")));
  press(document.activeElement!, "Enter");
  await gone("[role=menu]");
  expect(edit).toHaveBeenCalledOnce();
});

it.each<[string, (other: HTMLElement) => void, boolean]>([
  ["a sheet that just opened takes the focus", (other) => other.focus(), true],
  [
    "the person presses something else",
    (other) => other.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    false,
  ],
  ["the person goes on with Tab", () => press(document.activeElement!, "Tab"), false],
])("a menu whose list is still loading, when %s", async (_, happens, isOpen) => {
  const { named } = show(() => (
    <>
      <Menu label="Actions" items={[{ label: "Copy" }]} />
      <button>Other</button>
    </>
  ));
  const button = named("button", "Actions");
  button.focus();
  button.click();
  flush();
  expect(button.getAttribute("aria-busy")).toBe("true");
  happens(named("button", "Other"));
  await until(() => expect(button.getAttribute("aria-busy")).toBeNull());
  await new Promise((done) => setTimeout(done, 300));
  expect(document.querySelector("[role=menu]") !== null).toBe(isOpen);
  expect(button.getAttribute("aria-expanded")).toBe(String(isOpen));
});

it("a disabled entry leads nowhere", async () => {
  const chosen = vi.fn();
  const { $, named } = show(() => (
    <Menu
      label="More"
      items={[
        { label: "Edit" },
        { label: "Recordings", href: "/recordings", disabled: true, onSelect: chosen },
      ]}
    />
  ));
  $("button").click();
  await until(() => named("[role=menuitem]", "Recordings"));
  const entry = named("[role=menuitem]", "Recordings");
  expect(entry.tagName).toBe("DIV");
  expect(entry.hasAttribute("href")).toBe(false);
  expect(entry.getAttribute("aria-disabled")).toBe("true");
  entry.click();
  press(entry, "Enter");
  expect(chosen).not.toHaveBeenCalled();
});

it("a confirmation cannot be left while it runs", async () => {
  const { $, open } = asked({ save: { ...idle, isPending: true } });
  await until(() => $("[role=alertdialog]"));
  press($("[role=alertdialog]"), "Escape");
  await new Promise((done) => setTimeout(done, 20));
  expect(open()).toBe(true);
});

it("a confirmation starts without the error of the last time", async () => {
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<unknown>("in use");
  const begin = vi.fn(() => void setError(null));
  show(() => (
    <Confirm
      open={open()}
      onOpenChange={setOpen}
      title="Delete Rina Akter?"
      text="Gone for good."
      action="Delete"
      save={{ ...idle, error: error(), begin }}
      onConfirm={() => undefined}
    />
  ));
  setOpen(true);
  await until(() => expect(document.querySelector("[role=alertdialog]")).toBeTruthy());
  await until(() => expect(document.querySelector("[role=alert]")).toBeNull());
  expect(begin).toHaveBeenCalledOnce();
});

it("a title that changes keeps what was typed and what is being sent", async () => {
  const [count, setCount] = createSignal(3);
  const [isPending, setPending] = createSignal(false);
  const begin = vi.fn();
  let answer!: (isDone: boolean) => void;
  const [open, setOpen] = createSignal(true);
  const { $, named } = show(() => (
    <Confirm
      open={open()}
      onOpenChange={setOpen}
      title={`Publish ${count()} recordings?`}
      text="No way back."
      action="Lock it"
      save={{ ...idle, isPending: isPending(), begin }}
      fields={() => <Field name="reason" label="Reason" required />}
      onConfirm={() => new Promise((done) => (answer = done))}
    />
  ));
  await until(() => expect(document.querySelector("[name=reason]")).toBeTruthy());
  const reason = $<HTMLInputElement>("[name=reason]");
  type(reason, "a long reason");
  setCount(4);
  await until(() => expect($("[role=alertdialog]").textContent).toContain("Publish 4 recordings?"));
  expect($("[name=reason]")).toBe(reason);
  expect(reason.value).toBe("a long reason");
  named("button", "Lock it").click();
  setPending(true);
  await until(() => expect(answer).toBeTruthy());
  const begun = begin.mock.calls.length;
  setCount(5);
  await until(() => expect($("[role=alertdialog]").textContent).toContain("Publish 5 recordings?"));
  expect(begin).toHaveBeenCalledTimes(begun);
  setPending(false);
  answer(true);
  await until(() => expect(open()).toBe(false));
});

it("a confirmation can ask for a tick and a reason", async () => {
  const { $, named, onConfirm, open } = asked({
    fields: () => (
      <>
        <Checkbox name="sure" label="Every Ayah was heard" required />
        <Field name="reason" label="Reason" required />
      </>
    ),
    check: (fields) => ({ reason: fields.get("reason") === "x" ? "Say more." : undefined }),
  });
  await until(() => $("[name=reason]"));
  const go = named("button", "Lock plays run");
  go.click();
  await until(() => expect(describedBy($("[name=sure]"))).toEqual(["Tick this."]));
  expect(describedBy($("[name=reason]"))).toEqual(["Fill this in."]);
  expect(onConfirm).not.toHaveBeenCalled();
  $("[name=sure]").click();
  type($<HTMLInputElement>("[name=reason]"), "x");
  // Its part is asked for a second time when the page has nothing better to do.
  await new Promise((done) => setTimeout(done, 300));
  go.click();
  await until(() => expect(describedBy($("[name=reason]"))).toEqual(["Say more."]));
  type($<HTMLInputElement>("[name=reason]"), "Checked with the publisher");
  // Escape asks: something was written.
  press($("[name=reason]"), "Escape");
  await until(() => named("button", "Stay").click());
  await until(() => expect(document.querySelectorAll("[role=alertdialog]")).toHaveLength(1));
  go.click();
  await until(() => expect(open()).toBe(false));
  expect(onConfirm).toHaveBeenCalledOnce();
  const fields = onConfirm.mock.calls[0]![0] as FormData;
  expect(Object.fromEntries(fields)).toEqual({ sure: "on", reason: "Checked with the publisher" });
});

it("the focus goes to the heading when what opened a dialog is gone", async () => {
  const [open, setOpen] = createSignal(false);
  const [hasRow, setRow] = createSignal(true);
  const { $, named } = show(() => (
    <>
      <h1 tabindex="-1">People</h1>
      <Show when={hasRow()}>
        <button onClick={() => setOpen(true)}>Delete Rina</button>
      </Show>
      <Confirm
        open={open()}
        onOpenChange={setOpen}
        title="Delete?"
        text="Gone."
        action="Delete"
        onConfirm={() => undefined}
      />
    </>
  ));
  const row = named("button", "Delete Rina");
  row.focus();
  row.click();
  await until(() => named("button", "Delete"));
  named("button", "Delete").click();
  await gone("[role=alertdialog]");
  await until(() => expect(document.activeElement).toBe(row));
  // The list is read again.
  setRow(false);
  await until(() => expect(document.activeElement).toBe($("h1")));
});

it("says so when a part does not load, and tries again at the next press", async () => {
  let isThere = false;
  const Late = () => {
    const [part, get] = onDemand(() =>
      isThere ? Promise.resolve({ text: "the menu" }) : Promise.reject(new TypeError("404")),
    );
    return <button onClick={() => void get()}>{part()?.text ?? "Menu"}</button>;
  };
  const { $, named } = show(() => <Late />);
  // By itself it says nothing: nobody asked for it.
  await new Promise((done) => setTimeout(done, 300));
  expect(document.querySelector("[role=alert]")).toBeNull();
  $("button").click();
  await until(() => expect($("[role=alert]").textContent).toContain("This did not load."));
  expect(named("button", "Reload the page")).toBeTruthy();
  isThere = true;
  $("button").click();
  await until(() => expect($("button").textContent).toBe("the menu"));
  await until(() => expect(document.querySelector("[role=alert]")).toBeNull());
});

it("asks for the part alone, and loads no page, where that may not be", async () => {
  let isThere = false;
  const Late = () => {
    const [part, get] = onDemand(() =>
      isThere ? Promise.resolve({ text: "the menu" }) : Promise.reject(new TypeError("404")),
    );
    return <button onClick={() => void get()}>{part()?.text ?? "Menu"}</button>;
  };
  const { $, named } = show(() => <Late />, { mayReload: () => false });
  $("button").click();
  await until(() => expect($("[role=alert]").textContent).toContain("This did not load."));
  expect($("[role=alert]").textContent).not.toContain("Reload the page");
  isThere = true;
  named("button", "Try again").click();
  await until(() => expect($("button").textContent).toBe("the menu"));
  await until(() => expect(document.querySelector("[role=alert]")).toBeNull());
});

it.each(["pointerdown", "keydown", "focusin"])(
  "where the app wants it so, a part comes with the first %s, and a message does not wait",
  async (sign) => {
    let tries = 0;
    const Late = () => {
      const [part] = onDemand(() => Promise.resolve({ text: `try ${++tries}` }));
      return <p>{part()?.text ?? "nothing"}</p>;
    };
    const content = () => (
      <>
        <Late />
        <Toaster />
      </>
    );
    const { $ } = show(content, { loadsParts: "when used" });
    await new Promise((done) => setTimeout(done, 300));
    // Whatever is said by itself.
    showToast(`before ${sign}`);
    await until(() => expect(document.body.textContent).toContain(`before ${sign}`));
    expect(tries).toBe(0);
    $("p").dispatchEvent(new Event(sign, { bubbles: true }));
    await until(() => expect($("p").textContent).toBe("try 1"));
    $("p").dispatchEvent(new Event(sign, { bubbles: true }));
    expect(tries).toBe(1);
    await clearToasts();
  },
);

it("a part that nobody asks for is tried again when the network is back, and then no more", async () => {
  let isThere = false;
  let tries = 0;
  const Late = () => {
    const [part] = onDemand(() => {
      tries++;
      return isThere
        ? Promise.resolve({ text: "the notice" })
        : Promise.reject(new TypeError("404"));
    });
    return <p>{part()?.text ?? "nothing"}</p>;
  };
  const { $ } = show(() => <Late />);
  await until(() => expect(tries).toBe(1));
  isThere = true;
  window.dispatchEvent(new Event("online"));
  await until(() => expect($("p").textContent).toBe("the notice"));
  window.dispatchEvent(new Event("online"));
  await new Promise((done) => setTimeout(done, 20));
  expect(tries).toBe(2);
  expect(document.querySelector("[role=alert]")).toBeNull();
});

it("a dialog that cannot load is closed again, so that the next press tries anew", async () => {
  const [open, setOpen] = createSignal(false);
  const Late = () => {
    whileOpen(
      {
        get open() {
          return open();
        },
        onOpenChange: setOpen,
      },
      () => Promise.reject(new TypeError("404")),
    );
    return null;
  };
  show(() => <Late />);
  setOpen(true);
  await until(() => expect(document.querySelector("[role=alert]")).toBeTruthy());
  await until(() => expect(open()).toBe(false));
});

it("a popover belongs to its button", async () => {
  const [open, setOpen] = createSignal(false);
  let button: HTMLButtonElement | undefined;
  const { $ } = show(() => (
    <>
      <button ref={button} onClick={() => setOpen((o) => !o)}>
        Calendar
      </button>
      <Popover open={open()} onOpenChange={setOpen} anchor={() => button} label="Choose a day">
        <button>5</button>
      </Popover>
    </>
  ));
  button!.focus();
  button!.click();
  await until(() => expect($("[role=dialog]").getAttribute("aria-label")).toBe("Choose a day"));
  press($("[role=dialog]"), "Escape");
  await gone("[role=dialog]");
  await until(() => expect(document.activeElement).toBe(button));
});

it("tabs in a dialog show one part at a time", async () => {
  const [at, setAt] = createSignal("one");
  const items = [
    { id: "one", label: "Days", content: () => <p>First</p> },
    { id: "two", label: "People", content: () => <p>Second</p> },
  ];
  const { $, named } = show(() => (
    <Tabs label="Parts" items={items} value={at()} onChange={setAt} />
  ));
  expect($("[role=tabpanel]").textContent).toBe("First");
  setAt("two");
  await until(() => expect($("[role=tabpanel]").textContent).toBe("Second"));
  expect(named("[role=tab]", "People").getAttribute("aria-selected")).toBe("true");
});

it("Escape closes a dialog from one of its tabs too", async () => {
  const items = [{ id: "one", label: "Days", content: () => <p>First</p> }];
  const { named } = opened(Dialog, () => (
    <Tabs label="Parts" items={items} value="one" onChange={() => undefined} />
  ));
  await until(() => named("[role=tab]", "Days"));
  named("[role=tab]", "Days").focus();
  press(document.activeElement!, "Escape");
  await gone("[role=dialog]");
});

it("a long message stays longer than a short one, but not for ever", () => {
  expect(timeToRead("Playlist shared")).toBe(5_000);
  expect(timeToRead("a".repeat(100))).toBe(7_000);
  expect(timeToRead("a".repeat(1_000))).toBe(12_000);
});

it("a message is announced once, by a region that was there before it", async () => {
  const { $, root } = show(() => <Toaster />);
  await until(() => expect(document.querySelector("[aria-live]")).toBeTruthy());
  const region = $("[aria-live]");
  expect(region.getAttribute("aria-live")).toBe("polite");
  expect(region.textContent).toBe("");
  showToast("Playlist shared");
  await until(() => expect(region.textContent).toContain("Playlist shared"));
  expect(document.querySelectorAll("[aria-live], [role=status], [role=alert]")).toHaveLength(1);
  expect(root).toBeTruthy();
});

it("gives the focus to the heading when its opener is there and cannot be seen", () => {
  const { $ } = show(() => (
    <>
      <h1 tabindex="-1">People</h1>
      <fieldset disabled>
        <button>Publish</button>
      </fieldset>
    </>
  ));
  giveBack($("button"));
  expect(document.activeElement).toBe($("h1"));
});

it.each([
  ["is gone", (opener: HTMLElement) => opener.remove()],
  // jsdom focuses what cannot be seen, unless it is disabled.
  ["cannot be seen", (opener: HTMLElement) => opener.setAttribute("disabled", "")],
])("takes the focus out of a box that is on its way out when its opener %s", (_, lose) => {
  const { $, named } = show(() => (
    <>
      <h1 tabindex="-1">To publish</h1>
      <button>Publish ticked</button>
      <div role="alertdialog" data-closed="">
        <button>Publish</button>
      </div>
    </>
  ));
  const opener = named("button", "Publish ticked");
  lose(opener);
  named("button", "Publish").focus();
  giveBack(opener);
  expect(document.activeElement).toBe($("h1"));
});

it("leaves the focus with the opener of the dialog when a question goes with it", () => {
  // As it is while both are on their way out.
  const { named } = show(() => (
    <>
      <h1 tabindex="-1">People</h1>
      <button>Refuse</button>
      <div role="dialog" data-closed="">
        <button>Send</button>
      </div>
    </>
  ));
  giveBack(named("button", "Refuse"));
  giveBack(named("button", "Send"));
  expect(document.activeElement).toBe(named("button", "Refuse"));
});

it("tells the app of everything that opens and closes, for Back on a phone", async () => {
  let open = 0;
  const onLayer = () => {
    open++;
    return () => void open--;
  };
  const [isOpen, setOpen] = createSignal(false);
  const { $ } = show(
    () => (
      <Sheet open={isOpen()} onOpenChange={setOpen} title="Details">
        <Menu label="Actions" items={[{ label: "Copy" }]} />
      </Sheet>
    ),
    { onLayer },
  );
  setOpen(true);
  await until(() => expect(open).toBe(1));
  // With the focus in it: a list gives way to a focus that comes after it.
  await until(() => expect(document.activeElement).toBe($("[role=dialog]")));
  $("[aria-haspopup=menu]").click();
  await until(() => expect(open).toBe(2));
  $("[aria-haspopup=menu]").click();
  await until(() => expect(open).toBe(1));
  setOpen(false);
  await until(() => expect(open).toBe(0));
});

/** How much later the clock of the events is than that of the animations. */
const APART = 5_000;

/** Boxes that come up from 1000 to 1200, or are about to. Not in jsdom. */
function comingUp(startTime: number | null): { startTime: number | null } {
  const arrival = { startTime, effect: { getComputedTiming: () => ({ endTime: 200 }) } };
  Object.assign(Element.prototype, { getAnimations: () => [arrival] });
  let now = 0;
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) =>
    setTimeout(() => run((now = performance.now()))),
  );
  Object.defineProperty(document, "timeline", {
    configurable: true,
    value: {
      get currentTime() {
        return now - APART;
      },
    },
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, "getAnimations");
    Reflect.deleteProperty(document, "timeline");
  });
  return arrival;
}

/** A press by hand. When it is made counts, not when the page gets to it. */
const madeAt = (type: string, time: number) =>
  Object.defineProperty(
    new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 }),
    "timeStamp",
    {
      value: APART + time,
    },
  );
const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms));

it.each(["a sheet", "a question"])(
  "%s that is still coming up takes no press, however late a slow phone gets to it",
  async (which) => {
    const arrival = comingUp(null);
    const pressed = vi.fn(() => false as const);
    const { $, named } = show(() =>
      which === "a sheet" ? (
        <Sheet open onOpenChange={() => undefined} title="Menu">
          <Button onClick={pressed}>Go</Button>
        </Sheet>
      ) : (
        <Confirm
          open
          onOpenChange={() => undefined}
          title="Go?"
          text=""
          action="Go"
          onConfirm={pressed}
        />
      ),
    );
    await until(() => expect($("[role=dialog], [role=alertdialog]")).toBeTruthy());
    await pause(20);
    const go = named("button", "Go");
    const times = async (count: number) => {
      await pause();
      expect(pressed).toHaveBeenCalledTimes(count);
    };
    go.dispatchEvent(madeAt("click", 1_000));
    await times(0);
    arrival.startTime = 1_000;
    go.dispatchEvent(madeAt("click", 1_199));
    await times(0);
    // Down while it came up, and let go when it stood.
    go.dispatchEvent(madeAt("pointerdown", 1_150));
    go.dispatchEvent(madeAt("click", 1_250));
    await times(0);
    // A key is meant for what has the focus.
    go.click();
    await times(1);
    go.dispatchEvent(madeAt("pointerdown", 1_201));
    go.dispatchEvent(madeAt("click", 1_250));
    await times(2);
  },
);

it("a sheet stays when the second press falls beside it while it comes up", async () => {
  comingUp(1_000);
  const change = vi.fn();
  const { $ } = show(() => (
    <Sheet open onOpenChange={change} title="Menu">
      <p>Two weeks left.</p>
    </Sheet>
  ));
  await until(() => expect($("[role=dialog]")).toBeTruthy());
  // Kobalte listens from the next task on.
  await pause(20);
  document.body.dispatchEvent(madeAt("pointerdown", 1_100));
  await pause(20);
  expect(change).not.toHaveBeenCalled();
  document.body.dispatchEvent(madeAt("pointerdown", 1_300));
  await until(() => expect(change).toHaveBeenCalledWith(false));
});

/** Two rows, whose details stand beside them. */
function besideRows() {
  const [open, setOpen] = createSignal(false);
  const [row, setRow] = createSignal("Asha");
  const change = vi.fn((isOpen: boolean) => void setOpen(isOpen));
  const Row = (props: { name: string }) => (
    <button
      onClick={() => {
        setRow(props.name);
        setOpen(true);
      }}
    >
      {props.name}
    </button>
  );
  const shown = show(() => (
    <>
      <Row name="Asha" />
      <Row name="Badal" />
      <Sheet open={open()} onOpenChange={change} beside={row()} title={`About ${row()}`}>
        <p>Recites in Arabic.</p>
      </Sheet>
    </>
  ));
  const pressRow = (name: string) => {
    const button = shown.named<HTMLButtonElement>("button", name);
    button.focus();
    button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
    button.click();
  };
  return { ...shown, change, pressRow };
}

it("a sheet beside a list leaves the list in use, and shows one row after another", async () => {
  const { $, named, change, pressRow } = besideRows();
  pressRow("Asha");
  await until(() => expect($("[role=dialog]")?.textContent).toContain("About Asha"));
  const box = $("[role=dialog]");
  await until(() => expect(document.activeElement).toBe(box));
  // Neither dark nor locked.
  expect(document.querySelector("[inert], [aria-hidden=true]:not(svg)")).toBeNull();
  expect(document.body.style.overflow).not.toBe("hidden");
  expect(box.className).toContain("z-25");
  await pause(20);

  pressRow("Badal");
  await until(() => expect($("[role=dialog]").textContent).toContain("About Badal"));
  expect($("[role=dialog]")).toBe(box);
  expect(change).not.toHaveBeenCalled();
  await until(() => expect(document.activeElement).toBe(box));

  press(box, "Escape");
  await gone("[role=dialog]");
  // To the row that was looked at last.
  await until(() => expect(document.activeElement).toBe(named("button", "Badal")));
});

it("a sheet beside a list does not take the focus from who went back to the list", async () => {
  const { $, named, change, pressRow } = besideRows();
  pressRow("Asha");
  await until(() => expect(document.activeElement).toBe($("[role=dialog]")));
  const other = named<HTMLButtonElement>("button", "Badal");
  other.focus();
  press(other, "Escape");
  await until(() => expect(change).toHaveBeenCalledWith(false));
  await gone("[role=dialog]");
  await pause(20);
  expect(document.activeElement).toBe(other);
});

it("a sheet beside a list locks the page where there is no room for both", async () => {
  const real = globalThis.matchMedia;
  globalThis.matchMedia = ((media: string) =>
    Object.assign(new EventTarget(), { media, matches: false })) as unknown as typeof matchMedia;
  onTestFinished(() => {
    globalThis.matchMedia = real;
  });
  const { $, change, pressRow } = besideRows();
  pressRow("Asha");
  await until(() => expect(document.activeElement).toBe($("[role=dialog]")));
  expect($("[role=dialog]").className).toContain("z-50");
  await pause(20);
  document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
  await until(() => expect(change).toHaveBeenCalledWith(false));
});

it.each([
  ["nothing else was pressed", undefined, "What was not done"],
  ["another button was pressed since", "pointerdown", "Actions"],
  ["a key was pressed since", "keydown", "Actions"],
  ["something was filled in since", "input", "Actions"],
])("what a save left behind takes the focus when %s", async (_, pressed, has) => {
  document.body.innerHTML =
    '<div role="dialog"></div><h2 tabindex="-1">What was not done</h2><button>Actions</button>';
  const [title, button] = [document.querySelector("h2")!, document.querySelector("button")!];
  takeFocus(() => title);
  button.focus();
  if (pressed) button.dispatchEvent(new Event(pressed, { bubbles: true }));
  document.querySelector("[role=dialog]")!.remove();
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  expect(document.activeElement?.textContent).toBe(has);
  document.body.innerHTML = "";
});

it.each([
  ["stays with who went into a field", '<input id="to">', "to"],
  [
    "is taken from a field of the box that goes",
    '<div role="dialog"><input id="to"></div>',
    "note",
  ],
])("the focus %s before the note took it", async (_, field, has) => {
  document.body.innerHTML = `<h2 id="note" tabindex="-1">What was not done</h2>${field}`;
  takeFocus(() => document.querySelector("h2")!);
  document.querySelector("input")!.focus();
  document.querySelector("[role=dialog]")?.remove();
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  expect(document.activeElement?.id).toBe(has);
  document.body.innerHTML = "";
});
