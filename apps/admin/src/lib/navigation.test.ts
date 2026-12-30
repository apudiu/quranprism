import { Shield } from "@qp/ui/icons";
import { expect, it } from "vitest";

import type { Me } from "~/lib/account";
import { grouped, itemsFor, onPhone } from "~/lib/navigation";
import type { NavItem } from "~/lib/registry";

const me = (...permissions: string[]): Me => ({ id: "1", permissions }) as unknown as Me;
const item = (href: string, more: Partial<NavItem> = {}): NavItem => ({
  icon: Shield,
  labelKey: "start.title",
  hintKey: "start.title",
  href,
  group: "access",
  ...more,
});
const items = [
  item("/c", { anyOf: ["c:view"], order: 3, phone: 1 }),
  item("/a", { anyOf: ["a:view", "a:create"], order: 1, phone: 9 }),
  item("/b", { anyOf: ["b:view"], order: 2 }),
];

it("offers what one of the permissions opens, in the order of the group", () => {
  const seen = itemsFor(me("a:create", "c:view"), items);
  expect(grouped(seen)[0]!.items.map((i) => i.href)).toEqual(["/a", "/c"]);
});

it("offers nothing before it is known who asks, and has no empty group", () => {
  expect(itemsFor(undefined, items)).toEqual([]);
  expect(grouped([])).toEqual([]);
});

it("puts at most four on the phone, the most important first", () => {
  expect(onPhone(items).map((i) => i.href)).toEqual(["/a", "/c"]);
  const many = [1, 2, 3, 4, 5].map((n) => item(`/${n}`, { phone: n }));
  expect(onPhone(many).map((i) => i.href)).toEqual(["/5", "/4", "/3", "/2"]);
});
