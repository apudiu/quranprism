// The rules as an app gets them: which file may do what.
import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const problems = async (code, rules = {}, file = "src/modules/hrm/Page.tsx") => {
  const config = `{
    extends: [shared],
    overrides: [apiCallsThroughHooks, { ...apiCallsThroughHooks, rules: ${JSON.stringify(rules)} }],
  }`;
  return (await lint(code, { config, file })).filter((id) => /^qp\/|^no-restricted/.test(id));
};

it.each([
  ["a page only the browser renders", `import { clientOnly } from "@solidjs/web"; clientOnly(f);`],
  ["a session of its own", `import { createSession } from "@qp/api-client"; createSession();`],
  ["a client of its own", `import { createApiClient as c } from "@qp/api-client"; c();`],
  ["everything of the client", `import * as a from "@qp/api-client"; a.createSession();`],
  ["solid-query's hooks", `import { useQuery } from "@tanstack/solid-query"; useQuery();`],
  ["the cache", `import { useQueryClient } from "@tanstack/solid-query"; useQueryClient();`],
  ["an observer", `import { QueryObserver } from "@tanstack/solid-query"; new QueryObserver();`],
  ["query-core", `import { QueryClient } from "@tanstack/query-core"; new QueryClient();`],
  ["openapi-fetch", `import createClient from "openapi-fetch"; createClient();`],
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
    import { createSession } from "@qp/api-client";
    import { useQueryClient } from "@tanstack/solid-query";
    createSession(); useQueryClient(); fetch("/x");`;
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

it.each([
  ["a memo", `createMemo(() => unwrap(api.GET("/x")));`],
  ["a handler", `const save = () => api.POST("/x");`],
  ["a read in a mutationFn", `useApiMutation({ mutationFn: () => api.GET("/x") });`],
  ["a write in a queryFn", `useApiQuery(() => ({ queryFn: () => api.POST("/x") }));`],
  [
    "a write whose address only begins like a preview",
    `useApiQuery(() => ({ queryFn: () => api.POST("/x/preview/save") }));`,
  ],
  ["a preview outside of any hook", `const seen = () => api.POST("/x/preview");`],
  ["a write in onSuccess", `useApiMutation({ onSuccess: () => api.DELETE("/x") });`],
  ["a method by its name", `api["PATCH"]("/x");`],
  ["a method taken out", `const { PUT } = api;`],
  ["a method passed on", `call(session.api.GET);`],
])("rejects a request in %s", async (_, code) => {
  expect(await problems(code)).toEqual(["qp/api-calls"]);
});

it("allows requests inside the hooks", async () => {
  const code = `
    useApiQuery(() => ({ queryFn: async ({ signal }) => (await unwrap(api.GET("/x", { signal }))).a }));
    useApiInfiniteQuery(() => ({ queryFn({ cursor }) { return unwrap(api.GET("/x")); } }));
    useApiQuery(() => ({ queryFn: ({ signal }) => unwrap(api.POST("/x/preview", { body: {}, signal })) }));
    useApiQuery(() => ({ queryFn: () => unwrap(api.POST("/x/{id}/verify", { body: {} })) }));
    useApiMutation({ mutationFn: async (ids) => { for (const id of ids) await api.DELETE("/x"); } });`;
  expect(await problems(code)).toEqual([]);
});

it("allows a question that has a body in a read", async () => {
  const ask = (path, how = "POST") =>
    problems(`useApiQuery(() => ({ queryFn: () => unwrap(api.${how}(${path}, { body })) }));`);
  const BAD = ["qp/api-calls"];
  // At the same time: that is one run of oxlint, and not seven after each other.
  expect(
    await Promise.all([
      ask(`"/leave-requests/preview"`),
      ...[`"/leave-requests"`, `"/preview/leave"`, `path`, `"/x-preview"`].map((path) => ask(path)),
      ask(`"/leave-requests/preview"`, "PUT"),
      problems(`api.POST("/leave-requests/preview", { body });`),
    ]),
  ).toEqual([[], BAD, BAD, BAD, BAD, BAD, BAD]);
});

const change = (header) =>
  `useApiMutation({ mutationFn: (body, { ifMatch }) => api.PATCH("/x", { params: { header: { ${header} } } }) });`;

it.each([
  ["from the page", `"If-Match": person.data.revision`],
  ["put in quotes by hand", "'If-Match': `\"${person.data.revision}\"`"],
  ["in small letters", `"if-match": "3"`],
])("rejects a revision %s", async (_, header) => {
  expect(await problems(change(header))).toEqual(["qp/api-calls"]);
});

it("allows the revision that useApiMutation gives", async () => {
  expect(await problems(change(`"If-Match": ifMatch`))).toEqual([]);
  expect(
    await problems(
      `useApiMutation({ mutationFn: (b, save) => api.PATCH("/x", { params: { header: { "If-Match": save.ifMatch } } }) });`,
    ),
  ).toEqual([]);
});

/** A page that opens without a session, where the rule for those is off. */
const unsigned = (fn) =>
  problems(
    `const { api, publicApi } = useSession(); useApiMutation({ withoutSession: true, mutationFn: ${fn} });`,
    {
      "qp/public-saves": "off",
    },
  );

it.each([
  ["of the page", `(body) => api.POST("/x", { body })`],
  ["of the page, through the session", `(body) => session.api.POST("/x", { body })`],
  ["of the page, taken apart", `(body) => { const { POST } = api; return POST("/x", { body }); }`],
  ["it was not given, although that has no token", `(body) => publicApi.POST("/x", { body })`],
  ["that is another function's", `(body) => [1].map((api) => api.POST("/x", { body }))`],
])("rejects a save without a session through a client %s", async (_, fn) => {
  expect(await unsigned(fn)).toEqual(["qp/api-calls"]);
});

it.each([
  ["taken apart", `(body, { api }) => api.POST("/x", { body })`],
  ["as a whole", `async (body, save) => { await save.api.POST("/x", { body }); }`],
  ["under another name", `(body, { api: client }) => client.POST("/x", { body })`],
])("allows the client that mutationFn is given: %s", async (_, fn) => {
  expect(await unsigned(fn)).toEqual([]);
});

it("rejects a save without a session on a page that needs one", async () => {
  expect(await problems(`useApiMutation({ withoutSession: true, mutationFn: f });`)).toEqual([
    "qp/public-saves",
  ]);
});

it.each([
  ["set later", `options.withoutSession = true;`],
  ["set by its name in quotes", `options["withoutSession"] = true;`],
])("rejects it %s", async (_, code) => {
  expect(await problems(code)).toEqual(["qp/public-saves"]);
});

it("allows asking whether it is one", async () => {
  expect(await problems(`const isOpen = options.withoutSession ? a() : b();`)).toEqual([]);
});

it.each([
  ["imported", `import { Accept } from "~/modules/core/invite/Accept";`, 1],
  ["loaded", `const Accept = lazy(() => import("../core/invite"));`, 1],
  ["passed on", `export { Accept } from "~/modules/core/invite/Accept";`, 1],
  ["passed on whole", `export * from "~/modules/core/invite";`, 1],
  ["another folder", `import { List } from "~/modules/core/invitees/List";`, 0],
])("what belongs to a public page is not used elsewhere: %s", async (_, code, count) => {
  const found = await problems(code, { "qp/public-saves": ["error", { only: ["core/invite"] }] });
  expect(found).toEqual(Array(count).fill("qp/public-saves"));
});

it.each([
  ["a form", `<form onSubmit={save}><p /></form>`],
  ["an input", `<input name="search" />`],
  ["a select", `<select name="team" />`],
  ["a textarea", `<textarea name="reason" />`],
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
  ["new, on a page of many records", screen(`newRecord("contract")`)],
  [
    "new, where the props name a record",
    `function Row(props) { const save = () => send(props.row.id); return <Form record={newRecord("x")} save={save} onSubmit={f}><p /></Form>; }`,
  ],
  [
    "new, for a reason",
    `function A(props) { const save = () => send(props.leaveId); return <ReasonDialog record={newRecord("x")} save={save} onReason={() => done()} />; }`,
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
  ["new, for a person", screen(`newRecord("contract", person.data?.id)`)],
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
  ["another area", `import { x } from "../leave/x"; x;`],
  ["another module", `import { x } from "~/modules/hrm-payroll/runs/x"; x;`],
  ["another area on demand", `import("~/modules/hrm-attendance/leave/Page");`],
  ["the list of modules", `import { modules } from "~/modules"; modules;`],
  ["the index of its module", `import { x } from ".."; x;`],
])("keeps an area from importing %s", async (_, code) => {
  expect(await problems(code, {}, "src/modules/hrm-attendance/clock/Page.tsx")).toEqual([
    "qp/area-imports",
  ]);
});

it("lets an area import its own folder and what the app shares", async () => {
  const code = `
    import a from "./messages.en"; import b from "../messages.en";
    import c from "~/lib/account"; import d from "~/components/Page"; import e from "@qp/ui";
    import f from "~/modules/hrm-attendance/clock/x"; import("./Late");
    [a, b, c, d, e, f];`;
  expect(await problems(code, {}, "src/modules/hrm-attendance/clock/parts/Page.tsx")).toEqual([]);
  expect(
    await problems(`import x from "./clock/area"; x;`, {}, "src/modules/hrm-attendance/index.tsx"),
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
