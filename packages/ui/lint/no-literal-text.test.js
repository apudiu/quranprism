import { expect, it as one } from "vitest";

import { lint } from "./run-oxlint.js";

// All at once, for one run of oxlint.
const it = one.concurrent;

const count = async (code) => {
  const config = `{ ...shared, rules: { "qp/no-literal-text": "error" }, overrides: [] }`;
  return (await lint(code, { config, file: "screen.tsx" })).length;
};

it.each([
  ["text", `<h1>Sign in</h1>`],
  ["text in another script", `<h1>সাইন ইন</h1>`],
  ["a string in braces", `<p>{"Sign in"}</p>`],
  ["a template", "<p>{`${n} Surahs`}</p>"],
  ["a condition", `<p>{busy() ? t("a") : "Sign in"}</p>`],
  ["a default", `<p>{error() ?? "Something went wrong"}</p>`],
  ["a concatenation", `<p>{"Needs " + name()}</p>`],
  ["a render function", `<For each={xs}>{(x) => "item"}</For>`],
  ["placeholder", `<input placeholder="you@example.com" />`],
  ["title", `<a title={on() ? "Hide" : t("show")} />`],
  ["aria-label", `<nav aria-label="Main" />`],
  ["alt", `<img alt="Logo" />`],
  ["a component's label", `<Field label="Name" />`],
  ["a fallback", `<Loading fallback={"Loading"} />`],
  ["a navigation label", `const nav = [{ label: "Hello", href: "/hello" }];`],
  ["an error notice", `<ErrorNotice message="Could not load reciters." />`],
  ["a page title", `<PageTitle page="Reciters" />`],
  ["a component's heading", `<Empty heading="No reciters" />`],
  ["a component's description", `<Empty description={"Add one"} />`],
  ["textContent", `<p textContent="Saved" />`],
  ["a submit button's value", `<input type="submit" value="Save" />`],
  ["a constant", `const label = "Save changes"; const B = () => <button>{label}</button>;`],
  ["a constant in an attribute", `const hint = "Search"; const I = () => <input title={hint} />;`],
  ["a message in an object", `toast({ message: "Saved" });`],
  ["a heading in an object", `const c = { heading: "Name", id: "name" };`],
  ["an error signal", `setError("Could not save");`],
  ["a named error signal", `setNameError(bad ? "Too long" : null);`],
  ["a dialog", `if (confirm("Delete this?")) remove();`],
  ["a dialog on window", `window.alert("Saved");`],
  [
    "labels by status",
    `const L = { active: "Active", x: t("a.b") }; const B = (p) => <b>{L[p.s]}</b>;`,
  ],
  [
    "one of the labels",
    `const L = { active: "Active", gone: "Gone" }; const B = () => <b>{L.gone}</b>;`,
  ],
  [
    "typed labels",
    `const L = { active: "Active" } as const satisfies X; const B = (p) => <b>{L[p.s]}</b>;`,
  ],
  [
    "frozen labels",
    `const L = Object.freeze({ active: "Active" }); const B = (p) => <b>{L[p.s]}</b>;`,
  ],
  ["labels inside labels", `const L = { a: { on: "On" } }; const B = (p) => <b>{L[p.s].on}</b>;`],
  ["labels in a list", `const L = ["Active"]; const B = (p) => <b>{L[p.i]}</b>;`],
  [
    "labels with a default",
    `const L = { a: "Active" }; const B = (p) => <b title={L[p.s] ?? p.s} />;`,
  ],
  [
    "labels shown twice",
    `const L = { a: "Active" }; const B = (p) => <b title={L[p.s]}>{L[p.s]}</b>;`,
  ],
  ["a column's header", `const columns = [{ id: "published", header: "Published on" }];`],
  ["a component's text", `<Badge text="Active" />`],
  ["a hint", `<Field label={t("a.b")} hint="As in the passport" />`],
  ["a caption", `<Table caption={"Reciters"} />`],
  ["a legend", `<Group legend="Address" />`],
  ["a toast", `toast("Saved");`],
  ["a toast of a kind", `toast.success("Saved");`],
  ["a toast by another name", `showToast(ok ? t("a.b") : "Failed");`],
  ["the document's title", `document.title = "Reciters";`],
])("rejects %s", async (_, code) => {
  expect(await count(code)).toBe(1);
});

it.each([
  ["a message", `<h1 title={t("a.b")}>{t("auth.signIn")}</h1>`],
  ["a key chosen by a condition", `<p>{t(busy() ? "auth.signingIn" : "auth.signIn")}</p>`],
  ["a comparison", `<p>{state() === "signed-in" && name()}</p>`],
  ["attributes nobody reads", `<input type="email" class={on() ? "a" : "b"} />`],
  ["punctuation", `<p>{user()} · {role()} ({n})</p>`],
  ["other properties", `const m = { id: "hello", href: "/hello", labelKey: "hello.nav" };`],
  ["a translated notice", `<ErrorNotice message={t("a.b")} />`],
  ["a field's value", `<input type="hidden" value="French" />`],
  ["a constant that is a key", `const key = "auth.signIn"; const B = () => <p>{t(key)}</p>;`],
  ["a name that is not a constant", `const B = (p) => <p title={p.name}>{name}</p>;`],
  ["a constant from a call", `const label = t("a.b"); const B = () => <p>{label}</p>;`],
  ["keys by status", `const K = { active: "a.active" }; const B = (p) => <b>{t(K[p.s])}</b>;`],
  ["classes by status", `const C = { active: "green" }; const B = (p) => <b class={C[p.s]} />;`],
  [
    "the label that is translated",
    `const L = { a: t("a.b"), id: "x" }; const B = () => <b>{L.a}</b>;`,
  ],
  ["a translated toast", `toast.success(t("a.b")); toast(t("a.b"));`],
  ["a request's header", `api.POST("/x", { params: { header: { "Idempotency-Key": "k" } } });`],
  ["clearing an error", `setError(null); setNameError(t("a.b"));`],
])("allows %s", async (_, code) => {
  expect(await count(code)).toBe(0);
});
