import { createSignal, flush } from "solid-js";
import { expect, it, vi } from "vitest";

import { dataWords } from "../testing/data-words";
import { press, show, type, until } from "../testing/render";
import { Toaster } from "../overlay";
import {
  BulkResult,
  DataProvider,
  DiffList,
  FilterBar,
  tickedAfter,
  type BulkItem,
  type Filter,
} from "./index";

const wait = async (ms = 20): Promise<void> => {
  flush();
  await new Promise((done) => setTimeout(done, ms));
};
const OPTIONS = [
  { value: "s", label: "French" },
  { value: "f", label: "Persian" },
];

function bar(first: Record<string, string | undefined> = {}, more: Filter[] = []) {
  const [text, setText] = createSignal("");
  const [set, setSet] = createSignal(first);
  const onSearch = vi.fn((q: string) => void setText(q));
  const onFilter = vi.fn(
    (id: string, value: string | undefined) => void setSet((s) => ({ ...s, [id]: value })),
  );
  const onClear = vi.fn(() => {
    setText("");
    setSet({});
  });
  const shown = show(() => (
    <DataProvider text={dataWords}>
      <FilterBar
        label="Find reciters"
        search={{ label: "Name or code", value: text(), onSearch }}
        filters={[
          {
            id: "language",
            label: "Language",
            any: "All languages",
            options: OPTIONS,
            value: set().language,
          },
          {
            id: "source",
            label: "Source",
            any: "All sources",
            options: OPTIONS,
            value: set().source,
          },
          ...more,
        ]}
        onFilter={onFilter}
        onClear={onClear}
      />
    </DataProvider>
  ));
  const select = (name: string) => shown.named<HTMLSelectElement>("select", name);
  return {
    ...shown,
    setText,
    setSet,
    onSearch,
    onFilter,
    onClear,
    select,
    input: () => shown.$<HTMLInputElement>("input[type=search]"),
    chips: () => [...shown.root.querySelectorAll("[data-chip]")].map((c) => c.textContent),
  };
}
const choose = (el: HTMLSelectElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
};

it("searches after a pause or with Enter, once for each text", async () => {
  const b = bar();
  await wait();
  type(b.input(), "r");
  type(b.input(), "rina ");
  expect(b.onSearch).not.toHaveBeenCalled();
  await wait(400);
  expect(b.onSearch.mock.calls).toEqual([["rina"]]);
  expect(b.input().value).toBe("rina ");
  type(b.input(), "rina a");
  press(b.input(), "Enter");
  await wait(400);
  expect(b.onSearch.mock.calls).toEqual([["rina"], ["rina a"]]);
  b.named("button", "Clear the search").click();
  expect(b.onSearch).toHaveBeenLastCalledWith("");
  expect(document.activeElement).toBe(b.input());
});

it("does not take away what is typed on while the page answers, and takes another text", async () => {
  const b = bar();
  await wait();
  type(b.input(), "ri");
  press(b.input(), "Enter");
  type(b.input(), "rin");
  await wait();
  expect(b.input().value).toBe("rin");
  b.setText("other");
  await wait(400);
  expect(b.input().value).toBe("other");
  expect(b.onSearch).toHaveBeenCalledOnce();
});

it("shows what the page says is set, also after something was chosen", async () => {
  const b = bar({ language: "s" });
  await wait();
  expect(b.select("Language").value).toBe("s");
  expect(b.chips()).toEqual(["Language: French"]);
  choose(b.select("Source"), "f");
  expect(b.onFilter).toHaveBeenLastCalledWith("source", "f");
  await wait();
  expect(b.chips()).toEqual(["Language: French", "Source: Persian"]);
  b.setSet({ language: "f" });
  await wait();
  expect([b.select("Language").value, b.select("Source").value]).toEqual(["f", ""]);
  choose(b.select("Language"), "");
  expect(b.onFilter).toHaveBeenLastCalledWith("language", undefined);
  await wait();
  b.setSet({ language: "s", source: "s" });
  await wait();
  expect([b.select("Language").value, b.select("Source").value]).toEqual(["s", "s"]);
});

it("shows and takes away a filter that is not offered, or no longer", async () => {
  const b = bar({ language: "old" }, [
    { id: "narrator", label: "Narrator", value: "p1", valueLabel: "Rina Akter" },
  ]);
  await wait();
  expect(b.select("Language").value).toBe("old");
  expect(b.chips()).toEqual(["Language", "Narrator: Rina Akter"]);
  expect([...b.root.querySelectorAll("select")].map((s) => s.getAttribute("aria-label"))).toEqual([
    "Language",
    "Source",
  ]);
  b.named("button", "Remove Narrator: Rina Akter").click();
  expect(b.onFilter).toHaveBeenCalledWith("narrator", undefined);
});

it("leaves the focus with the next chip, and at the start after the last", async () => {
  const b = bar({ language: "s", source: "f" });
  await wait();
  const chip = b.named("button", "Remove Language: French");
  chip.focus();
  chip.click();
  await wait();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove Source: Persian");
  const all = b.named("button", "Clear all");
  all.focus();
  all.click();
  await wait();
  expect(b.onClear).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(b.input());
});

it("has the filters behind a button on the phone", async () => {
  const b = bar({ language: "s" });
  await wait();
  b.named("button", "Filters (1)").click();
  await until(() => expect(document.querySelector("[role=dialog] select")).toBeTruthy());
  const select = document.querySelector<HTMLSelectElement>("[role=dialog] select")!;
  expect(select.labels[0]!.textContent).toBe("Language");
  choose(select, "f");
  await wait();
  expect(b.chips()).toEqual(["Language: Persian"]);
  expect(select.isConnected).toBe(true);
  b.named("button", "Show the list").click();
  await until(() => expect(document.querySelector("[role=dialog]")).toBeNull());
});

it("lists what changed, from what to what", async () => {
  const { root } = show(() => (
    <DataProvider text={dataWords}>
      <DiffList
        label="Changes"
        beforeLabel="Version 1"
        changes={[
          { id: "a", label: "Language", before: "French", after: "Persian" },
          { id: "b", label: "Narrator", before: null, after: "" },
          { id: "c", label: "Plays", before: () => <i>1.00</i>, after: () => <i>−2.00</i> },
          { id: "d", label: "Account", isHidden: true, before: "123", after: "456" },
        ]}
      />
    </DataProvider>
  ));
  const cells = [...root.querySelectorAll("tr")].map((tr) =>
    [...tr.children].map((c) => c.textContent),
  );
  expect(cells).toEqual([
    ["Field", "Version 1", "After"],
    ["Language", "French", "Persian"],
    ["Narrator", "Nothing", "Nothing"],
    ["Plays", "1.00", "−2.00"],
    ["Account", "Changed"],
  ]);
  expect(root.textContent).not.toContain("123");
});

const items = (...status: BulkItem["status"][]): BulkItem[] =>
  status.map((s, i) => ({
    id: `p${i}`,
    label: `Name ${i}`,
    status: s,
    text: s === "refused" ? "Locked." : undefined,
  }));

function bulk(picked?: string[]) {
  const [answer, setAnswer] = createSignal<BulkItem[]>();
  const [keys, setKeys] = createSignal<ReadonlySet<string> | undefined>(picked && new Set(picked));
  const onClose = vi.fn(() => void setAnswer(undefined));
  const onRetry = vi.fn();
  const shown = show(() => (
    <DataProvider text={dataWords}>
      <h1 tabindex="-1">People</h1>
      <button>Publish</button>
      <BulkResult items={answer()} onClose={onClose} onRetry={onRetry} picked={keys()} />
      <Toaster />
    </DataProvider>
  ));
  return { ...shown, setAnswer, setKeys, onClose, onRetry };
}

it("tells of those that were refused, first and with the reason, and tries them again", async () => {
  const b = bulk();
  const answer = items("done", "unknown", "refused", "unchanged", "refused");
  b.named("button", "Publish").focus();
  b.setAnswer(answer);
  await until(() =>
    expect(b.$("[role=alert]").textContent).toBe(
      "1 done, 1 unchanged, 2 not done, 1 not confirmed",
    ),
  );
  const [open, rest] = [...b.root.querySelectorAll("ul")];
  expect([...open!.children].map((li) => li.textContent)).toEqual([
    "Name 2Locked.",
    "Name 4Locked.",
    "Name 1No answer.",
  ]);
  expect(rest!.closest("details")!.open).toBe(false);
  expect([...rest!.children].map((li) => li.textContent)).toEqual(["Name 3"]);
  expect([...tickedAfter(answer)(new Set(["p3", "p9"]))].sort()).toEqual(["p1", "p2", "p4", "p9"]);
  b.named("button", "Try the 3 again").click();
  expect(b.onRetry).toHaveBeenCalledWith(["p2", "p4", "p1"]);
  const close = b.named("button", "Close");
  close.focus();
  close.click();
  await until(() => expect(b.root.querySelector("section")).toBeNull());
  expect(document.activeElement).toBe(b.named("button", "Publish"));
});

it("comes into view with the focus, once the box that asked is gone", async () => {
  const b = bulk();
  const box = document.createElement("div");
  box.setAttribute("role", "alertdialog");
  document.body.append(box);
  const seen = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
  b.named("button", "Publish").focus();
  b.setAnswer(items("done", "refused"));
  await until(() => expect(b.$("[role=alert]")).toBeTruthy());
  await wait(60);
  expect(seen).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(b.named("button", "Publish"));
  box.remove();
  await until(() => expect(document.activeElement).toBe(b.$("[role=alert]")));
  expect(seen.mock.contexts).toEqual([b.$("[role=alert]")]);
  seen.mockRestore();
});

it("tries only those again that are still ticked", async () => {
  const b = bulk(["p0", "p1", "p2"]);
  b.setAnswer(items("refused", "refused", "refused"));
  await until(() => expect(b.named("button", "Try the 3 again")).toBeTruthy());
  b.setKeys(new Set(["p2"]));
  await wait();
  b.named("button", "Try the 1 again").click();
  expect(b.onRetry).toHaveBeenCalledWith(["p2"]);
  b.setKeys(new Set<string>());
  await wait();
  expect(b.root.textContent).not.toContain("again");
});

it("goes to its heading when the last that could be tried again went through", async () => {
  const b = bulk(["p0", "p1", "p2"]);
  b.setAnswer(items("refused", "refused", "unknown"));
  await until(() => expect(b.named("button", "Try the 3 again")).toBeTruthy());
  b.setKeys(new Set(["p1", "p2"]));
  await wait();
  const again = b.named("button", "Try the 2 again");
  again.focus();
  again.click();
  b.setAnswer([
    { id: "p1", label: "Name 1", status: "done" },
    { id: "p2", label: "Name 2", status: "done" },
  ]);
  b.setKeys(new Set<string>());
  await until(() => expect(b.$("[role=alert]").textContent).toBe("2 done, 1 not done"));
  expect(b.root.textContent).not.toContain("again");
  await until(() => expect(document.activeElement).toBe(b.$("[role=alert]")));
});

it("does not count the answer to another call into the last one", async () => {
  const b = bulk();
  b.setAnswer(items("done", "refused", "refused"));
  await until(() => expect(b.named("button", "Try the 2 again")).toBeTruthy());
  b.named("button", "Try the 2 again").click();
  b.setAnswer([{ id: "p7", label: "Name 7", status: "refused" }]);
  await until(() => expect(b.$("[role=alert]").textContent).toBe("0 done, 1 not done"));
});

it("a call after it was closed stands alone, also when it is about the same ones", async () => {
  const b = bulk();
  b.setAnswer(items("done", "refused", "refused"));
  await until(() => expect(b.named("button", "Try the 2 again")).toBeTruthy());
  b.named("button", "Try the 2 again").click();
  b.named("button", "Close").click();
  await until(() => expect(b.root.querySelector("section")).toBeNull());
  b.setAnswer([{ id: "p1", label: "Name 1", status: "refused" }]);
  await until(() => expect(b.$("[role=alert]").textContent).toBe("0 done, 1 not done"));
});

it("counts what came of trying again into the whole, and does not lose the focus", async () => {
  const b = bulk();
  b.setAnswer(items("done", "refused", "refused"));
  await until(() => expect(b.named("button", "Try the 2 again")).toBeTruthy());
  const again = b.named("button", "Try the 2 again");
  again.focus();
  again.click();
  b.setAnswer([
    { id: "p1", label: "Name 1", status: "done" },
    { id: "p2", label: "Name 2", status: "refused", text: "Locked." },
  ]);
  await until(() => expect(b.$("[role=alert]").textContent).toBe("2 done, 1 not done"));
  b.named("button", "Try the 1 again").click();
  b.setAnswer([{ id: "p2", label: "Name 2", status: "done" }]);
  await until(() => expect(document.body.textContent).toContain("3 done"));
  expect(b.root.querySelector("section")).toBeNull();
  expect(document.activeElement).toBe(b.$("h1"));
  // The next call for many is another one.
  b.setAnswer(items("refused"));
  await until(() => expect(b.$("[role=alert]").textContent).toBe("0 done, 1 not done"));
});

it("says it in passing when none was refused", async () => {
  const b = bulk();
  b.setAnswer(items("done", "done"));
  await until(() => expect(document.body.textContent).toContain("2 done"));
  expect(b.root.querySelector("section")).toBeNull();
  expect(b.onClose).toHaveBeenCalledOnce();
});

it("asks for a Bangla letter in the one way the API compares", async () => {
  const b = bar();
  await wait();
  // One sign for the letter and its dot; the API has it as two.
  const typed = "\u09df\u0995";
  type(b.input(), typed);
  press(b.input(), "Enter");
  expect(b.onSearch).toHaveBeenLastCalledWith(typed.normalize("NFC"));
  expect(typed.normalize("NFC")).not.toBe(typed);
  await wait();
  expect(b.input().value).toBe(typed);
});

it("clears a text, too, that was not searched yet", async () => {
  const b = bar({ language: "s" });
  await wait();
  type(b.input(), "rina");
  b.named("button", "Clear all").click();
  await wait(400);
  expect(b.input().value).toBe("");
  expect(b.onSearch).not.toHaveBeenCalled();
  expect(b.onClear).toHaveBeenCalledOnce();
  // The same text again is searched.
  type(b.input(), "rina");
  await wait(400);
  expect(b.onSearch.mock.calls).toEqual([["rina"]]);
});

it("lets the browser suggest nothing that somebody else typed or ticked", async () => {
  const b = bar();
  await wait();
  const fields = [...b.root.querySelectorAll("input, select")];
  expect(fields).toHaveLength(3);
  expect(fields.map((el) => el.getAttribute("autocomplete"))).toEqual(["off", "off", "off"]);
});
