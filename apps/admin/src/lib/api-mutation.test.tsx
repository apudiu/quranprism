// What this app adds to the saves of @qp/app: the permission.
import { createGroup } from "@qp/api-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useApiMutation, type ApiMutation } from "~/lib/api-mutation";
import { fakeBrowser, openTab, signedInAs, until, type FakeAPI, type Tab } from "~/lib/testing";

const SAVE = "POST /v1/admin/groups";
let api: FakeAPI;
let tab: Tab;
let save: ApiMutation<string>;

function Form() {
  save = useApiMutation<string, unknown>({
    mutationFn: (name) => createGroup({ name }),
    permission: "group:create",
  });
  return <p>{save.isForbidden ? "forbidden" : save.isBlocked ? "blocked" : "ready"}</p>;
}

beforeEach(() => {
  api = fakeBrowser();
  history.replaceState(null, "", "/login");
  signedInAs("ann");
});
afterEach(() => {
  tab.close();
  vi.unstubAllGlobals();
});

it.each([
  ["has it", ["group:create"], "ready"],
  ["lacks it", ["group:view"], "forbidden"],
])("with a permission, when the caller %s", async (_, permissions, shown) => {
  api.routes[SAVE] = () => Response.json({});
  let known: (res: Response) => void = undefined!;
  api.routes["GET /v1/me"] = () => new Promise((resolve) => (known = resolve));
  tab = openTab(() => <Form />);
  // Not known yet: nothing can be saved, but nothing is hidden either.
  await until(() => expect(known).toBeDefined());
  await tab.shows("blocked");
  known(Response.json({ ...api.person("ann"), permissions }));
  await tab.shows(shown);
  expect(await save.mutate("one")).toBe(shown === "ready");
  expect(api.times(SAVE)).toBe(shown === "ready" ? 1 : 0);
});
