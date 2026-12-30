import { operations } from "@qp/ui/lint";
import { expect, test } from "vitest";

import * as client from "./generated";

test("the lint rules know every function of the client by its name", () => {
  const names = Object.keys(operations);
  const sending = Object.keys(client).filter((name) => !/^get.+Url$/.test(name));
  expect(names.toSorted()).toEqual(sending.toSorted());
  expect(operations).toMatchObject({ listGroups: "read", createGroup: "write", logIn: "write" });
});
