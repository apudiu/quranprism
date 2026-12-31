import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "搜索",
  found: { other: message<{ count: string }>("{{ count }} 章") },
  nothing: "没有找到结果。请输入章名的一部分、章的序号，或者像 2:255 这样的节。",
};
