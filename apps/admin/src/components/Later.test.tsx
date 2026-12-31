import { Dialog } from "@qp/ui/overlay";
import { createSignal, lazy } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Later } from "~/components/Later";
import { fakeBrowser, openTab, signedInAs, until, type Tab } from "~/lib/testing";

let tab: Tab;
let isBroken: boolean;
let loads: number;
let coming: Promise<void> | undefined;

beforeEach(() => {
  fakeBrowser();
  signedInAs("ann");
  isBroken = true;
  loads = 0;
  coming = undefined;
  // Said there for whoever looks for the reason.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  tab.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const dialog = (): HTMLElement | null => document.querySelector("[role=dialog]:not([data-closed])");
const press = (name: string, within: ParentNode = document): void =>
  [...within.querySelectorAll("button")].find((b) => b.textContent.trim() === name)!.click();

function open(isBox: boolean): void {
  tab = openTab(() => {
    const [isOpen, setOpen] = createSignal(false);
    const Part = lazy(async () => {
      loads++;
      await coming;
      if (isBroken) throw new Error("no such script");
      return {
        default: () =>
          isBox ? (
            <Dialog open={isOpen()} onOpenChange={setOpen} title="The box">
              Its form
            </Dialog>
          ) : (
            <p>The part</p>
          ),
      };
    });
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        <Later when={isOpen()} onClose={isBox ? () => setOpen(false) : undefined}>
          <Part />
        </Later>
      </>
    );
  });
}

it("says over the page that a box could not be loaded, and tries again there", async () => {
  open(true);
  press("Open");
  await until(() => expect(dialog()?.textContent).toContain("This could not be shown."));
  // A second time in vain.
  press("Try again", dialog()!);
  await until(() => expect(loads).toBe(2));
  await new Promise((done) => setTimeout(done, 50));
  isBroken = false;
  press("Try again", dialog()!);
  await until(() => expect(dialog()?.textContent).toContain("Its form"));
  expect(document.body.textContent).not.toContain("This could not be shown.");
});

it("says that a box is on its way while its script comes", async () => {
  isBroken = false;
  let arrives = (): void => undefined;
  coming = new Promise((done) => (arrives = done));
  open(true);
  press("Open");
  await until(() =>
    expect(document.querySelector("[role=status]")?.textContent).toContain("One moment"),
  );
  arrives();
  await until(() => expect(dialog()?.textContent).toContain("Its form"));
  expect(document.body.textContent).not.toContain("One moment");
});

it("says nothing over the page while a part of the page comes, which has its own place", async () => {
  isBroken = false;
  let arrives = (): void => undefined;
  coming = new Promise((done) => (arrives = done));
  open(false);
  press("Open");
  await until(() => expect(loads).toBe(1));
  await new Promise((done) => setTimeout(done, 50));
  expect(document.querySelector("[role=status]")).toBeNull();
  arrives();
  await tab.shows("The part");
});

it("can be closed, and says it again when the box is opened again", async () => {
  open(true);
  press("Open");
  await until(() => expect(dialog()?.textContent).toContain("This could not be shown."));
  dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => expect(dialog()).toBeNull());
  press("Open");
  await until(() => expect(dialog()?.textContent).toContain("This could not be shown."));
});

it("says it in the place of a part that is on the page", async () => {
  open(false);
  press("Open");
  await tab.shows("This could not be shown.");
  expect(dialog()).toBeNull();
  isBroken = false;
  press("Try again");
  await tab.shows("The part");
});
