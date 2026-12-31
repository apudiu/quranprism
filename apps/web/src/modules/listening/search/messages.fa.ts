import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "جست‌وجو",
  found: {
    one: message<{ count: string }>("{{ count }} سوره"),
    other: message<{ count: string }>("{{ count }} سوره"),
  },
  nothing: "چیزی پیدا نشد. بخشی از نام سوره، شمارهٔ آن یا آیه‌ای مانند ۲:۲۵۵ را بنویسید.",
};
