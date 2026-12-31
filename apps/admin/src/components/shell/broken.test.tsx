// A part of the app that breaks, and what is left standing.
import { createRouter, useLocation, useNavigate, useParams } from "@solidjs/router";
import { Show, createSignal } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Page } from "~/components/Page";
import { AppShell } from "~/components/shell/AppShell";
import { fakeBrowser, openTab, signedInAs, type Tab } from "~/lib/testing";

let tab: Tab;
let go: ReturnType<typeof useNavigate>;
let breaks: boolean;
const [isAllowed, setAllowed] = createSignal(true);

function Group() {
  const params = useParams();
  return <Page title={`group ${params.id}`}>text</Page>;
}

function Breaks() {
  if (breaks) throw new Error("the page broke");
  return <Page title="whole again">text</Page>;
}

const Gated = () => (
  <Show when={isAllowed()} fallback={<Page title="no access">text</Page>}>
    <Page title="gated">text</Page>
  </Show>
);

function open(path: string): void {
  history.replaceState(null, "", path);
  const Router = createRouter({
    routes: [
      { path: "/", component: () => <Page title="start">text</Page> },
      { path: "/groups/:id", component: Group },
      { path: "/breaks", component: Breaks },
      { path: "/gated", component: Gated },
    ],
  });
  tab = openTab(() => (
    <Router>
      {(props) => {
        go = useNavigate();
        const location = useLocation();
        return (
          <AppShell>
            {props.children}
            <i>{location.pathname}</i>
          </AppShell>
        );
      }}
    </Router>
  ));
}

const press = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("button")]
    .find((b) => (b.getAttribute("aria-label") ?? b.textContent) === label)!
    .click();
const focused = () => document.activeElement?.textContent;

beforeEach(() => {
  fakeBrowser();
  signedInAs("ann");
  breaks = true;
  setAllowed(true);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  tab.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The first in here: which page was shown last outlives a tab of these tests.
it("puts the focus on the heading from one record to the next", async () => {
  open("/groups/1");
  await tab.shows("group 1");
  // A page load leaves it at the top.
  expect(document.activeElement).toBe(document.body);
  go("/groups/2");
  await vi.waitFor(() => expect(focused()).toBe("group 2"));
});

it("says in the heading that a page broke, and tries again there", async () => {
  open("/");
  await tab.shows("start");
  go("/breaks");
  await vi.waitFor(() => expect(focused()).toBe("Something went wrong"));
  expect(document.title).toBe("Something went wrong · quranprism admin");
  expect(tab.root.querySelector("header")).not.toBeNull();
  breaks = false;
  press("Try again");
  await vi.waitFor(() => expect(tab.root.querySelector("h1")?.textContent).toBe("whole again"));
});

it("leaves a page that broke for another", async () => {
  open("/breaks");
  await tab.shows("This page stopped working.");
  // Why, for whoever builds it: only in development.
  await tab.shows("Error: the page broke");
  go("/");
  await vi.waitFor(() => expect(focused()).toBe("start"));
});

it("keeps it there when the page gives way to another at the same address", async () => {
  open("/");
  await tab.shows("start");
  go("/gated");
  await vi.waitFor(() => expect(focused()).toBe("gated"));
  setAllowed(false);
  await vi.waitFor(() => expect(focused()).toBe("no access"));
});
