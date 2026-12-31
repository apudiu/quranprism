import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  app: {
    description: "逐节聆听古兰经：先是阿拉伯语原文，然后是您选择的译文，全部由真人诵读。",
  },
  offline: {
    title: "您已离线",
    text: "此页面需要网络连接。请检查网络后重试。",
    again: "重试",
  },
  failed: {
    title: "出了点问题",
    text: "无法生成此页面。请稍后重试。",
  },
  link: {
    noScript: "请在浏览器中启用 JavaScript，然后重新打开邮件中的链接。",
  },
};
