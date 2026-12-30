// The rules as an app gets them: which file may do what.
import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const problems = async (code, rules = {}, file = "src/modules/catalog/Page.tsx") => {
  const config = `{
    extends: [shared],
    overrides: [apiCallsThroughHooks, { ...apiCallsThroughHooks, rules: ${JSON.stringify(rules)} }],
  }`;
  return (await lint(code, { config, file })).filter((id) => /^qp\/|^no-restricted/.test(id));
};

it.each([
  ["a page only the browser renders", `import { clientOnly } from "@solidjs/web"; clientOnly(f);`],
  ["what sets the token", `import { setAccessToken as s } from "@qp/api-client"; s("x");`],
  [
    "what says where the API is",
    `import { configure } from "@qp/api-client"; configure({ baseUrl: "/x" });`,
  ],
  ["what renews the session", `import { restoreSession } from "@qp/api-client"; restoreSession();`],
  ["solid-query's hooks", `import { useQuery } from "@tanstack/solid-query"; useQuery();`],
  ["the cache", `import { useQueryClient } from "@tanstack/solid-query"; useQueryClient();`],
  ["an observer", `import { QueryObserver } from "@tanstack/solid-query"; new QueryObserver();`],
  ["query-core", `import { QueryClient } from "@tanstack/query-core"; new QueryClient();`],
])("rejects importing %s, outside src/lib", async (_, code) => {
  expect(await problems(code)).toEqual(["no-restricted-imports"]);
});

it.each([
  ["fetch", `fetch("/x");`, "no-restricted-globals"],
  ["window.fetch", `window.fetch("/x");`, "no-restricted-properties"],
  ["globalThis.fetch", `globalThis["fetch"]("/x");`, "no-restricted-properties"],
  ["XMLHttpRequest", `new XMLHttpRequest();`, "no-restricted-globals"],
])("rejects %s, outside src/lib", async (_, code, rule) => {
  expect(await problems(code)).toEqual([rule]);
});

it("leaves src/lib its tools, except solid-query's hooks", async () => {
  const code = `
    import { restoreSession } from "@qp/api-client";
    import { useQueryClient } from "@tanstack/solid-query";
    restoreSession(); useQueryClient(); fetch("/x");`;
  expect(await problems(code, {}, "src/lib/session.tsx")).toEqual([]);
  const hook = `import { useMutation } from "@tanstack/solid-query"; useMutation();`;
  expect(await problems(hook, {}, "src/lib/account.ts")).toEqual(["no-restricted-imports"]);
  const query = `import { useQuery } from "@tanstack/solid-query"; useQuery();`;
  expect(await problems(query, {}, "src/lib/api-query.ts")).toEqual([]);
});

it("allows the provider at the root of the app", async () => {
  const code = `import { QueryClientProvider } from "@tanstack/solid-query"; QueryClientProvider;`;
  expect(await problems(code, {}, "src/App.tsx")).toEqual([]);
});

/** Code that uses these functions of the client. */
const using = (names, code) => `import { ${names} } from "@qp/api-client"; ${code}`;

it.each([
  ["a memo", using("listGroups", `createMemo(() => listGroups());`)],
  ["a handler", using("createGroup", `const save = () => createGroup(body);`)],
  ["a read in a mutationFn", using("getMe", `useApiMutation({ mutationFn: () => getMe() });`)],
  [
    "a write in a queryFn",
    using("createGroup", `useApiQuery(() => ({ queryFn: () => createGroup(body) }));`),
  ],
  [
    "a write in onSuccess",
    using("deleteGroup", `useApiMutation({ onSuccess: () => deleteGroup(id) });`),
  ],
  ["a function under another name", using("updateMe as change", `change(body);`)],
  ["a function passed on", using("listUsers", `call(listUsers);`)],
  ["a function kept", using("listUsers", `const read = listUsers;`)],
  ["a function in an object", using("listUsers", `const reads = { listUsers };`)],
  ["the client on demand", `import("@qp/api-client");`],
  ["the client passed on", `export { listGroups } from "@qp/api-client";`],
])("rejects a request in %s", async (_, code) => {
  expect(await problems(code)).toEqual(["qp/api-calls"]);
});

it.each([
  ["taken", `import * as api from "@qp/api-client"; api.listGroups();`],
  ["passed on", `export * from "@qp/api-client";`],
])("rejects the client as a whole: %s", async (_, code) => {
  // Its session is in there too.
  expect(await problems(code)).toEqual(["no-restricted-imports", "qp/api-calls"]);
});

it("allows requests inside the hooks", async () => {
  const code = using(
    "createGroup, deleteGroup, getMe, listGroups, listUsers, ApiError, type User",
    `
    useApiQuery(() => ({ queryFn: async ({ signal }) => (await listGroups({}, { signal })).items }));
    useApiInfiniteQuery(() => ({ queryFn({ pageParam }) { return listUsers({ cursor: pageParam }); } }));
    useApiQuery(() => ({ queryFn: () => getMe() }));
    useApiMutation({ mutationFn: createGroup });
    useApiMutation({ "mutationFn": async (ids) => { for (const id of ids) await deleteGroup(id); } });
    const isGone = (error) => error instanceof ApiError && error.status === 404;
    type Groups = Awaited<ReturnType<typeof listGroups>>;
    let user: User | Groups | undefined; void [isGone, user];`,
  );
  expect(await problems(code)).toEqual([]);
});

it("a function of the same name that is not the client's is no request", async () => {
  expect(await problems(`import { listGroups } from "~/lib/groups"; listGroups();`)).toEqual([]);
  const inner = using("listGroups", `const f = (listGroups) => listGroups(); f(() => 1);`);
  expect(await problems(inner)).toEqual([]);
});

it("allows types of the client to be passed on", async () => {
  expect(await problems(`export type { User } from "@qp/api-client";`)).toEqual([]);
});

it("allows a question that has a body in a read", async () => {
  const description = new URL("./testing-openapi.json", import.meta.url).href;
  const ask = (name, hook = "useApiQuery(() => ({ queryFn: () => ask(body) }));") =>
    problems(using(`${name} as ask`, hook), { "qp/api-calls": ["error", { description }] });
  const BAD = ["qp/api-calls"];
  // At the same time: that is one run of oxlint, and not eight after each other.
  expect(
    await Promise.all([
      ask("previewPlaylist"),
      ask("verifyFile"),
      ask("previewPlaylist", "useApiMutation({ mutationFn: ask });"),
      ...["savePreview", "createInPreview", "createPlaylistPreview", "replaceCheck"].map((name) =>
        ask(name),
      ),
      ask("previewPlaylist", "const seen = () => ask(body);"),
    ]),
  ).toEqual([[], [], [], BAD, BAD, BAD, BAD, BAD]);
});

it.each([
  ["a form", `<form onSubmit={save}><p /></form>`],
  ["an input", `<input name="search" />`],
  ["a select", `<select name="language" />`],
  ["a textarea", `<textarea name="note" />`],
])("rejects %s the browser refills", async (_, code) => {
  expect(await problems(code)).toEqual(["qp/no-bare-form"]);
});

it.each([
  ["Form and Field", `<Form save={s} onSubmit={f}><Field name="a" label={t("a.b")} /></Form>`],
  ["a control in a Field", `<Field name="a" label={l}>{(c) => <select {...c} />}</Field>`],
  ["a control that says so itself", `<input type="search" autocomplete="off" />`],
  ["a button", `<input type="submit" value={t("a.b")} />`],
])("allows %s", async (_, code) => {
  expect(await problems(code)).toEqual([]);
});

const screen = (record, more = "") =>
  `function Screen(props) { const params = useParams(); ${more} return <Form record={${record}} save={s} onSubmit={f}><p /></Form>; }`;

it.each([
  ["new, on a page of many records", screen(`newRecord("reciter")`)],
  [
    "new, where the props name a record",
    `function Row(props) { const save = () => send(props.row.id); return <Form record={newRecord("x")} save={save} onSubmit={f}><p /></Form>; }`,
  ],
  [
    "new, for a reason",
    `function A(props) { const save = () => send(props.reciterId); return <ReasonDialog record={newRecord("x")} save={save} onReason={() => done()} />; }`,
  ],
  ["the address", screen(`params`)],
  ["made from the address", screen(`{ id: params.id }`)],
  [
    "sent to where the page is",
    `function A() { const params = useParams(); return <Form record={person.data} save={s} onSubmit={(f) => send(params.id, f)}><p /></Form>; }`,
  ],
  [
    "sent to a prop of the page",
    `function A(props) { return <Form record={person.data} save={s} onSubmit={(f) => send(props.personId, f)}><p /></Form>; }`,
  ],
  [
    "sent there by a function",
    `function A() { const params = useParams(); const send = (f) => save(params.id, f); return <Form record={person.data} save={s} onSubmit={send}><p /></Form>; }`,
  ],
  [
    "sent there by a function in a function",
    `function A() { const params = useParams(); const send = (f) => save(params.id, f); return <Form record={person.data} save={s} onSubmit={(f) => send(f)}><p /></Form>; }`,
  ],
  ["made behind a condition", screen(`person.data && { id: params.id }`)],
])("rejects a form whose record is %s", async (_, code) => {
  expect(await problems(code)).toEqual(["qp/form-record"]);
});

it.each([
  ["as it was loaded", screen(`person.data`)],
  ["new, for a person", screen(`newRecord("reciter", person.data?.id)`)],
  [
    "new, on a page of its own",
    `function Add() { return <Form record={newRecord("x")} save={s} onSubmit={f}><p /></Form>; }`,
  ],
  [
    "new, for the one it is sent to",
    `function A(props) { return <Form record={newRecord("x", props.personId)} save={s} onSubmit={(f) => send(props.personId, f)}><p /></Form>; }`,
  ],
  [
    "from the row",
    `function Row(props) { return <Form record={props.row} save={s} onSubmit={f}><p /></Form>; }`,
  ],
])("allows a record %s", async (_, code) => {
  expect(await problems(code)).toEqual([]);
});

it.each([
  ["Kobalte", `import * as Dialog from "@kobalte/core/dialog"; Dialog;`],
  ["an icon", `import { X } from "@lucide/solid"; X;`],
  ["an icon by its path", `import X from "@lucide/solid/icons/x"; X;`],
  ["Kobalte on demand", `import("@kobalte/core/dialog");`],
])("leaves %s to packages/ui", async (_, code) => {
  expect(await problems(code)).toEqual(["qp/ui-imports"]);
});

it.each([
  ["another area", `import { x } from "../reciters/x"; x;`],
  ["another module", `import { x } from "~/modules/access/groups/x"; x;`],
  ["another area on demand", `import("~/modules/catalog/reciters/Page");`],
  ["the list of modules", `import { modules } from "~/modules"; modules;`],
  ["the index of its module", `import { x } from ".."; x;`],
])("keeps an area from importing %s", async (_, code) => {
  expect(await problems(code, {}, "src/modules/catalog/surahs/Page.tsx")).toEqual([
    "qp/area-imports",
  ]);
});

it("lets an area import its own folder and what the app shares", async () => {
  const code = `
    import a from "./messages.en"; import b from "../messages.en";
    import c from "~/lib/account"; import d from "~/components/Page"; import e from "@qp/ui";
    import f from "~/modules/catalog/surahs/x"; import("./Late");
    [a, b, c, d, e, f];`;
  expect(await problems(code, {}, "src/modules/catalog/surahs/parts/Page.tsx")).toEqual([]);
  expect(
    await problems(`import x from "./surahs/area"; x;`, {}, "src/modules/catalog/index.tsx"),
  ).toEqual([]);
});

it.each([
  ["a parameter", `export const f = (_: string) => 1;`],
  ["a variable", `const _old = 1;`],
  ["an error", `try { f(); } catch (_error) { g(); }`],
  ["a part of a list", `export const f = ([_a, b]) => b;`],
])("reports %s that nobody uses, also when its name begins with _", async (_, code) => {
  const config = `{ extends: [shared] }`;
  expect(await lint(code, { config, file: "src/x.ts" })).toEqual(["no-unused-vars"]);
});

it("every screen turns with the direction of the page", async () => {
  expect(await problems(`<p class="ml-4 text-start" />`)).toEqual(["qp/logical-sides"]);
});

it("no screen has a look of its own", async () => {
  expect(await problems(`<p class="text-[13px] text-small" />`)).toEqual(["qp/own-look"]);
});
