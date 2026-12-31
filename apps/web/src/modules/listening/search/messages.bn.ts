import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "খুঁজুন",
  found: {
    one: message<{ count: string }>("{{ count }}টি সূরা"),
    other: message<{ count: string }>("{{ count }}টি সূরা"),
  },
  nothing: "কিছু পাওয়া যায়নি। নামের অংশ, নম্বর, অথবা ২:২৫৫-এর মতো আয়াত লিখে দেখুন।",
};
