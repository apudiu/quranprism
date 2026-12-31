import { listGroups } from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Loaded } from "~/components/Loaded";
import { fakeBrowser, listOf, openTab, signedInAs, type FakeAPI, type Tab } from "~/lib/testing";

const DATA = "GET /v1/admin/groups";
let api: FakeAPI;
let tab: Tab;
let query: ApiQuery<number | undefined>;

beforeEach(() => {
  api = fakeBrowser();
  signedInAs("ann");
});

afterEach(() => {
  tab.close();
  vi.unstubAllGlobals();
});

function open(): void {
  tab = openTab(() => {
    query = useApiQuery(() => ({
      queryKey: ["list"],
      queryFn: async () => (await listGroups()).items?.length,
    }));
    return (
      <Loaded query={query} back={<a href="/list">Back to the list</a>}>
        {(count) => <p>{count()} records</p>}
      </Loaded>
    );
  });
}

it("keeps its place, then shows the answer, and keeps that when asking again fails", async () => {
  api.routes[DATA] = () => listOf([1, 2]);
  open();
  expect(tab.root.querySelector("[aria-busy]")).toBeTruthy();
  await tab.shows("2 records");
  expect(tab.root.querySelector("[aria-busy]")).toBeNull();

  api.fail(DATA, 400);
  query.refetch();
  await tab.shows("Could not refresh. Showing what we had.");
  expect(tab.root.textContent).toContain("2 records");
});

it("offers to try again after a failure, and does", async () => {
  api.fail(DATA, 400);
  open();
  await tab.shows("We could not load this.");
  api.routes[DATA] = () => listOf([1]);
  tab.root.querySelector("button")!.click();
  await tab.shows("1 records");
  expect(tab.root.textContent).not.toContain("could not load");
});

it("says that a record is not there, with a way back, also when it goes later", async () => {
  api.routes[DATA] = () => listOf([1]);
  open();
  await tab.shows("1 records");
  api.fail(DATA, 404);
  query.refetch();
  await tab.shows("This does not exist, or it was removed.");
  expect(tab.root.textContent).toContain("Back to the list");
  expect(tab.root.textContent).not.toContain("records");
});
