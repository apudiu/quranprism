// Leaving a form that holds something unsaved, through this app's router.
import { hidePage } from "@qp/app/page";
import { Field, Form } from "@qp/ui/form";
import { createRouter } from "@solidjs/router";
import { afterEach, beforeEach, expect, it } from "vitest";

import { fakeBrowser, openTab, signedInAs, until, type Tab } from "~/lib/testing";

const idle = { isPending: false, isBlocked: false, error: null };
let tab: Tab;

beforeEach(async () => {
  fakeBrowser();
  signedInAs("ann");
  history.replaceState(null, "", "/edit");
  const Edit = () => (
    <Form record={{ id: "1" }} save={idle} onSubmit={() => false}>
      <Field name="name" label="Name" />
      <a href="/list">Back</a>
    </Form>
  );
  const Router = createRouter({
    routes: [
      { path: "/edit", component: Edit },
      { path: "/list", component: () => <p>the list</p> },
    ],
  });
  tab = openTab(() => <Router>{(props) => <>{props.children}</>}</Router>);
  await until(() => expect(tab.root.querySelector("input")).toBeTruthy());
});

afterEach(() => tab.close());

const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === name);

function typeName(): HTMLInputElement {
  const input = tab.root.querySelector("input")!;
  input.value = "Rina";
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  return input;
}

it("goes on when nothing was typed", async () => {
  tab.root.querySelector("a")!.click();
  await tab.shows("the list");
});

it("asks first when something was, and stays by default", async () => {
  const input = typeName();
  await until(() => expect(tab.root.querySelector("form[data-unsaved]")).toBeTruthy());
  tab.root.querySelector("a")!.click();
  // The question is loaded on demand, which takes a while on a busy machine.
  await until(() => expect(document.activeElement).toBe(button("Stay")));
  button("Stay")!.click();
  await until(() => expect(button("Stay")).toBeUndefined());
  expect(location.pathname).toBe("/edit");
  expect(input.value).toBe("Rina");

  tab.root.querySelector("a")!.click();
  await until(() => expect(button("Leave")).toBeTruthy());
  button("Leave")!.click();
  await tab.shows("the list");
});

it("does not hold up a session that ends", async () => {
  typeName();
  const leaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  await until(() => expect(leaving()).toBe(true));
  hidePage();
  expect(leaving()).toBe(false);
});
