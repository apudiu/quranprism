import * as kit from "@qp/ui";
import * as calendar from "@qp/ui/calendar";
import * as data from "@qp/ui/data";
import * as feedback from "@qp/ui/feedback";
import * as form from "@qp/ui/form";
import * as inputs from "@qp/ui/form/inputs";
import * as foundation from "@qp/ui/foundation";
import * as overlay from "@qp/ui/overlay";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { demoPart } from "~/lib/paths";
import { FakeAPI, fakeBrowser, until } from "~/lib/testing";
import { at, closeApp, dialogShows, main, openApp, press, shows, text } from "~/lib/testing-app";

import { KINDS } from "./DesignPage";
import { samples } from "./samples.en";
import { words } from "./words.en";

const sources = import.meta.glob<string>("./*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});
const pages = Object.entries(sources)
  .filter(([file]) => !file.includes(".test."))
  .map(([, source]) => source)
  .join("\n");

/** The settings, which have no look, and what the frame and `Page` bring to every page. */
const NOT_SEEN = ["UiProvider", "DataProvider", "InputProvider", "Toaster", "BackToTop"];
const parts = [kit, calendar, data, feedback, form, inputs, foundation, overlay]
  .flatMap((entry) => Object.entries(entry))
  .filter(([name, what]) => /^[A-Z][a-z]/.test(name) && typeof what === "function")
  .map(([name]) => name);

describe("the pages with every shared part", () => {
  it("knows the parts", () => {
    expect(parts).toContain("DataTable");
    expect(parts.length).toBeGreaterThan(50);
    expect(NOT_SEEN.filter((name) => !parts.includes(name))).toEqual([]);
  });

  it("leaves none of them out", () => {
    const missing = parts.filter(
      (name) => !NOT_SEEN.includes(name) && !new RegExp(`<${name}[\\s>]`).test(pages),
    );
    expect(missing).toEqual([]);
  });

  it("gives every sample a name of its own", () => {
    const names = Object.values(samples).map(([name]) => name.toLowerCase());
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it("shows every sample that has a name", () => {
    const used = new Set([...pages.matchAll(/of="(\w+)"/g)].map((m) => m[1]));
    expect(Object.keys(samples).filter((name) => !used.has(name))).toEqual([]);
  });
});

describe("a page of them", () => {
  beforeEach(() => {
    fakeBrowser();
    new FakeAPI();
  });
  afterEach(closeApp);

  it.each(KINDS.map((kind) => [kind.id, kind.parts] as const))(
    "opens without a sign-in: %s",
    async (kind, shown) => {
      openApp(demoPart(kind));
      await shows(words.title);
      for (const part of shown) {
        await until(() => expect(document.getElementById(part.id)?.textContent).toBeTruthy());
      }
      // As many as its file has, so none of them broke.
      expect(main().querySelectorAll("[data-sample]").length).toBeGreaterThan(4);
      expect(text()).not.toContain("Something went wrong. Load the page again.");
    },
  );

  it("starts with the look", async () => {
    openApp("/design");
    await shows(words.versesFor);
  });

  it("says so where there is no such kind", async () => {
    openApp(demoPart("nothing"));
    await shows(words.notFound);
  });

  it("changes the colours and the direction, and puts them back on the way out", async () => {
    const root = document.documentElement;
    openApp(demoPart("page"));
    await shows(words.title);
    await press(words.settings.palettes.plum);
    await until(() => expect(root.dataset.palette).toBe("plum"));
    await press(words.settings.rtl);
    await until(() => expect(root.dir).toBe("rtl"));
    await press(words.index.opens);
    await at(demoPart("opens"));
    expect(root.dataset.palette).toBe("plum");
    closeApp();
    expect(root.dataset.palette).toBeUndefined();
    expect(root.dir).toBe("");
  });

  it("opens a dialog", async () => {
    openApp(demoPart("opens"));
    await shows(words.openDialog);
    await press(words.openDialog);
    await dialogShows(words.openDialog);
  });
});
