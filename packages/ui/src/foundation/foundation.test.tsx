import { Show, createSignal } from "solid-js";
import { expect, it, onTestFinished, vi } from "vitest";

import { Download } from "../icons";
import { press, show, until } from "../testing/render";
import { BackToTop } from "./BackToTop";
import { Badge } from "./Badge";
import { Button, IconButton } from "./Button";
import { DateText, TimeText } from "./DateText";
import { PageHeader, type PageAction } from "./PageHeader";
import { PersonName } from "./PersonName";
import { Definition, DefinitionList, Section } from "./Section";
import { TabLinks } from "./TabLinks";

it("a busy button keeps its words and the focus, and does nothing", async () => {
  const pressed = vi.fn();
  const [busy, setBusy] = createSignal(false);
  const { $ } = show(() => (
    <Button busy={busy()} onClick={pressed}>
      Lock plays run
    </Button>
  ));
  const button = $<HTMLButtonElement>("button");
  expect(button.type).toBe("button");
  button.focus();
  button.click();
  expect(pressed).toHaveBeenCalledTimes(1);

  setBusy(true);
  await until(() => expect(button.getAttribute("aria-busy")).toBe("true"));
  expect(button.disabled).toBe(false);
  expect(document.activeElement).toBe(button);
  expect(button.textContent).toContain("Lock plays run");
  expect(button.textContent).toContain("Working");
  button.click();
  expect(pressed).toHaveBeenCalledTimes(1);
});

it("a busy submit button does not send again", async () => {
  const { $ } = show(() => (
    <form onSubmit={(e) => (e.preventDefault(), sent())}>
      <Button type="submit" busy>
        Save
      </Button>
    </form>
  ));
  const sent = vi.fn();
  $("button").click();
  expect(sent).not.toHaveBeenCalled();
});

it("a button that leads somewhere is a link", () => {
  const { $ } = show(() => (
    <Button href="/people/new" variant="primary" icon={Download}>
      Add reciter
    </Button>
  ));
  expect($("a").getAttribute("href")).toBe("/people/new");
  expect($("a").textContent).toBe("Add reciter");
  expect($("svg").getAttribute("aria-hidden")).toBe("true");
});

it("a button with only an icon has a name", () => {
  const { $ } = show(() => <IconButton icon={Download} label="Next month" />);
  expect($("button").getAttribute("aria-label")).toBe("Next month");
});

it("a badge always has words", () => {
  const { root } = show(() => <Badge tone="attn">Late by 21 min</Badge>);
  expect(root.textContent).toBe("Late by 21 min");
});

it("a time waits for its zone, and names it when the reader is elsewhere", async () => {
  const [zone, setZone] = createSignal<string>();
  const { root } = show(() => <TimeText value="2026-12-05T03:21:00Z" zone={zone()} />);
  expect(root.textContent).toBe("");
  const here = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  setZone(here);
  await until(() => expect(root.textContent).toMatch(/^\d+:\d\d\s[ap]m$/));
  setZone(here === "Pacific/Kiritimati" ? "Asia/Dhaka" : "Pacific/Kiritimati");
  await until(() => expect(root.textContent).toMatch(/[ap]m (Kiritimati|Dhaka)$/));
});

it("a date is the day the API said", () => {
  const { $ } = show(() => <DateText value="2026-12-05" />);
  expect($("time").getAttribute("datetime")).toBe("2026-12-05");
  expect($("time").textContent).toBe("5 Dec 2026");
});

it("a person's whole name can always be read", () => {
  const name = "Mohammad Abdullah Al Mamun (মোহাম্মদ আব্দুল্লাহ আল মামুন)";
  const { $ } = show(() => <PersonName name={name} code="E-0042" href="/people/1" />);
  expect($("a").textContent).toBe(name);
  expect($("a").title).toBe(name);
  expect($("a [dir]").getAttribute("dir")).toBe("auto");
});

it("a link gives way in a list on the phone like the name in it, or it lies over what is beside it", () => {
  const { $ } = show(() => <PersonName name="Mohammad Abdullah Al Mamun" href="/people/1" />);
  for (const part of ["a", "a [dir]"]) {
    expect($(part).classList).toContain("min-w-[12ch]");
    expect($(part).classList).toContain("max-md:group-data-list/table:min-w-0");
  }
});

it("a section is named by its heading", () => {
  const { $ } = show(() => <Section title="Recordings">…</Section>);
  expect(document.getElementById($("section").getAttribute("aria-labelledby")!)?.textContent).toBe(
    "Recordings",
  );
});

it("a value that loads takes the place that was kept", async () => {
  const [email, setEmail] = createSignal<string>();
  const { $ } = show(() => (
    <DefinitionList>
      <Definition label="Email">{email()}</Definition>
    </DefinitionList>
  ));
  expect($("dd [aria-hidden]")).toBeTruthy();
  const row = $("dt");
  setEmail("rina@acme.test");
  await until(() => expect($("dd").textContent).toBe("rina@acme.test"));
  expect($("dt")).toBe(row);
});

it("a value stays the same element when the record is read again", async () => {
  const [person, setPerson] = createSignal<{ narrator: string; rev: number }>();
  const { $, root } = show(() => (
    <DefinitionList>
      <Definition label="Narrator">
        {person() && <PersonName name={person()!.narrator} href="/people/1" />}
      </Definition>
      <Definition label="Version">{person()?.rev}</Definition>
      <Show when={(person()?.rev ?? 0) > 2}>
        <Definition label="Left">yes</Definition>
      </Show>
    </DefinitionList>
  ));
  expect(root.querySelectorAll("dd [aria-hidden]")).toHaveLength(2);
  setPerson({ narrator: "Rina", rev: 1 });
  await until(() => expect($("a").textContent).toBe("Rina"));
  const link = $("a");
  link.focus();
  setPerson({ narrator: "Rina", rev: 2 });
  await until(() => expect(root.querySelectorAll("dd")[1]!.textContent).toBe("2"));
  setPerson({ narrator: "Karim", rev: 3 });
  await until(() => expect(link.textContent).toBe("Karim"));
  expect($("a")).toBe(link);
  expect(document.activeElement).toBe(link);
  expect(root.textContent).toContain("Left");
});

it("an action keeps the focus when its label changes", async () => {
  const [count, setCount] = createSignal(1);
  const { named } = show(() => (
    <PageHeader heading="Inbox" actions={[{ id: "publish", label: `Publish ${count()}` }]} />
  ));
  const action = named("button", "Publish 1");
  action.focus();
  setCount(2);
  await until(() => expect(action.textContent).toContain("Publish 2"));
  expect(document.activeElement).toBe(action);
});

it("a tab with an address is a link", () => {
  const items = [
    { label: "Personal", href: "/people/1" },
    { label: "Recordings", href: "/people/1/recordings" },
  ];
  const { $ } = show(() => <TabLinks label="Reciter" items={items} current="/people/1" />);
  expect($("nav").getAttribute("aria-label")).toBe("Reciter");
  expect($("[aria-current=page]").getAttribute("href")).toBe("/people/1");
});

it("the actions of a page are the same on the phone, in another place", async () => {
  const lock = vi.fn();
  const recompute = vi.fn();
  const [busy, setBusy] = createSignal(false);
  const actions = (): PageAction[] => [
    { label: "Lock", onSelect: lock, busy: busy() },
    { label: "Compute again", onSelect: recompute },
    { label: "Delete run", inMenu: true, variant: "danger" },
  ];
  const { root, named } = show(() => (
    <PageHeader
      heading="December 2026"
      back={{ href: "/reciters", label: "Reciters" }}
      actions={actions()}
    />
  ));
  expect(root.querySelector("h1")?.textContent).toBe("December 2026");
  const [desktop, phoneMenu] = [...root.querySelectorAll("header > div > div")].slice(1);
  const names = [...desktop!.querySelectorAll("button")].map((b) => b.textContent);
  // The primary one stands at the edge.
  expect(names).toEqual(["More", "Compute again", "Lock"]);
  desktop!.querySelectorAll("button")[2]!.click();
  root.querySelector<HTMLButtonElement>("header > div:last-child button")!.click();
  expect(lock).toHaveBeenCalledTimes(2);

  const button = desktop!.querySelectorAll("button")[2]!;
  button.focus();
  setBusy(true);
  await until(() => expect(button.getAttribute("aria-busy")).toBe("true"));
  expect(document.activeElement).toBe(button);

  press(phoneMenu!.querySelector("button")!, "ArrowDown");
  await until(() => expect(named("[role=menuitem]", "Delete run")).toBeTruthy());
  expect([...document.querySelectorAll("[role=menuitem]")].map((i) => i.textContent)).toEqual([
    "Compute again",
    "Delete run",
  ]);
});

it("brings the open tab into sight without moving the page", async () => {
  const at = (left: number, right: number) => ({ left, right }) as DOMRect;
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    return this.tagName === "NAV" ? at(0, 300) : at(420, 520);
  });
  onTestFinished(() => rect.mockRestore());
  const { $ } = show(() => (
    <TabLinks
      label="Parts"
      current="/b"
      items={[
        { label: "A", href: "/a" },
        { label: "B", href: "/b" },
      ]}
    />
  ));
  // Past the edge that fades, where there is more behind it.
  await until(() => expect($("nav").scrollLeft).toBe(252));
});

it("fades the edge behind which there are more tabs", async () => {
  const size = (name: "scrollWidth" | "clientWidth", width: () => number) =>
    vi.spyOn(Element.prototype, name, "get").mockImplementation(width);
  let room = 200;
  const spies = [size("scrollWidth", () => 500), size("clientWidth", () => room)];
  const looks: (() => void)[] = [];
  const Real = globalThis.ResizeObserver;
  vi.stubGlobal(
    "ResizeObserver",
    class extends Real {
      constructor(look: ResizeObserverCallback) {
        super(look);
        looks.push(() => look([], this));
      }
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
    for (const spy of spies) spy.mockRestore();
  });
  const { $ } = show(() => (
    <TabLinks label="Parts" current="/a" items={[{ label: "A", href: "/a" }]} />
  ));
  const nav = $("nav");
  const more = (): string =>
    ["left", "right"].filter((side) => nav.hasAttribute(`data-more-${side}`)).join();
  const go = (left: number): string => {
    nav.scrollLeft = left;
    nav.dispatchEvent(new Event("scroll"));
    return more();
  };
  await until(() => expect(go(0)).toBe("right"));
  expect(go(150)).toBe("left,right");
  expect(go(300)).toBe("left");
  go(0);
  // The phone is turned.
  room = 500;
  for (const look of looks) look();
  expect(more()).toBe("");
});

it("the way back to the top comes two screens down, and takes the keyboard along", async () => {
  let see: (isIntersecting: boolean) => void = () => undefined;
  let margin: string | undefined;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(tell: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        margin = options?.rootMargin;
        see = (isIntersecting) =>
          tell(
            [{ isIntersecting } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  let isStill = false;
  vi.stubGlobal("matchMedia", () => ({ matches: isStill }));
  const { $, root } = show(() => (
    <main>
      <h1 tabindex="-1">Reciters</h1>
      <BackToTop label="Back to top" />
    </main>
  ));
  await until(() => expect(margin).toBe("200% 0px 0px 0px"));
  see(true);
  expect(root.querySelector("button")).toBeNull();
  see(false);
  await until(() => expect($("button").getAttribute("aria-label")).toBe("Back to top"));
  $("button").click();
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  isStill = true;
  $("button").click();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "instant" });
  expect(document.activeElement).toBe($("h1"));
  // Up with the keys, while the button has the focus.
  $("button").focus();
  see(true);
  await until(() => expect(root.querySelector("button")).toBeNull());
  expect(document.activeElement).toBe($("h1"));
  vi.unstubAllGlobals();
});
