import { listGroups } from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createRouter } from "@solidjs/router";
import { lazy } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { gate } from "~/components/Gate";
import { Page } from "~/components/Page";
import {
  fakeBrowser,
  listOf,
  openTab,
  signedInAs,
  until,
  type FakeAPI,
  type Tab,
} from "~/lib/testing";

const LIST = "GET /v1/admin/groups";
let api: FakeAPI;
let tab: Tab;

function Secret() {
  const list = useApiQuery(() => ({ queryKey: ["list"], queryFn: () => listGroups() }));
  return <Page title="Secret">{list.data?.total} of them</Page>;
}
const load = () => Promise.resolve({ default: Secret });

function open(): void {
  const page = gate({ path: "/", component: lazy(load), anyOf: ["one:view", "two:view"] });
  const Router = createRouter({ routes: [{ path: "/", component: page }] });
  tab = openTab(() => <Router>{(props) => <>{props.children}</>}</Router>);
}

beforeEach(() => {
  api = fakeBrowser();
  api.routes[LIST] = () => listOf([]);
  history.replaceState(null, "", "/");
  signedInAs("ann");
});
afterEach(() => {
  tab.close();
  vi.unstubAllGlobals();
});

it("opens with one of the permissions", async () => {
  api.permissions.ann = ["two:view"];
  open();
  await tab.shows("0 of them");
});

it("stays shut without them, and asks the API for nothing (ACL-5)", async () => {
  api.permissions.ann = ["three:view"];
  open();
  await tab.shows("You don't have access to this page.");
  expect(api.times(LIST)).toBe(0);
});

it("says that it is loading until that is known", async () => {
  let answer!: (res: Response) => void;
  api.routes["GET /v1/me"] = () => new Promise((done) => (answer = done));
  open();
  await until(() => expect(answer).toBeDefined());
  expect(tab.root.textContent).toContain("Loading…");
  api.permissions.ann = ["one:view"];
  answer(Response.json(api.person("ann")));
  await tab.shows("0 of them");
});
