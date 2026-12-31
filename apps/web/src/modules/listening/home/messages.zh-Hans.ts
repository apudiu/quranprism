import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "用您的语言聆听古兰经",
  description:
    "逐节聆听古兰经，免费且无广告：先是阿拉伯语原文，然后是您选择的译文，全部由真人诵读。",
  about: "每一节先播放阿拉伯语，再播放您选择的语言，全部由真人诵读。免费，无广告，无需账号。",
  surahs: "各章",
};
