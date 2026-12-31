import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  late: "此页面可能没有完全加载。请重新加载，邮件中的链接仍然有效。",
  verify: {
    title: "确认您的电子邮箱地址",
    text: "还差一步：按下按钮即可确认您的地址。",
    confirm: "确认地址",
    failed: "地址未能确认。",
    doneTitle: "您的地址已确认",
    done: "谢谢。您无需再做任何操作。",
    already: "此链接已使用过，您的地址已确认。您无需再做任何操作。",
    sentTitle: "请查看您的邮箱",
    sent: message<{ email: string }>(
      "我们已向 {{ email }} 发送了一封邮件。请打开其中的链接以确认您的地址。链接 24 小时内有效。",
    ),
    sentHint: "几分钟后仍未收到邮件？请查看垃圾邮件文件夹。",
    wrongAddress: "地址有误",
    meanwhile: "在此期间您可以收听。",
    guest: "您注册账号时，我们给您发送了一封邮件。请打开其中的链接以确认您的地址。",
  },
  sendTo: {
    text: "如果需要重新发送邮件，请在此输入您的地址。",
    submit: "发送新邮件",
    sent: message<{ email: string }>(
      "如果地址为 {{ email }} 的账号正在等待确认，邮件正在发送途中。也请查看垃圾邮件文件夹。",
    ),
    another: "使用其他地址",
    invalid: "此地址无效。请检查是否有输入错误。",
    confirmed: "您的地址已经确认？",
  },
  reset: {
    title: "设置新密码",
    text: "之后您会在所有设备上退出登录，并使用新密码登录。",
    submit: "保存密码",
    doneTitle: "您的新密码已保存",
    done: "该账号已在所有设备上退出登录。请使用新密码登录。",
    none: "设置新密码需要我们提供的链接。我们会将其发送到您的电子邮箱。",
    again: "获取链接",
  },
  change: {
    title: "确认更改地址",
    text: "如果您要更改账号的电子邮箱地址，请按下按钮。",
    confirm: "确认更改",
    failed: "更改未能确认。",
    taken: "此地址现已被另一个账号使用。您的地址保持不变。",
    doneTitle: "地址已更改",
    done: "从现在起，请使用新地址登录。",
    halfTitle: "还需一次确认",
    half: "此地址已确认。现在请打开我们发送到另一个地址的邮件中的链接。",
    none: "您可以在设置中更改电子邮箱地址。",
    settings: "打开设置",
  },
  dead: {
    title: "此链接已失效",
    verify: "链接已使用过，或已超过 24 小时。如果您收到了多封邮件，只有最后一封中的链接有效。",
    reset: "链接已使用过，或已超过一小时。如果您收到了多封邮件，只有最后一封中的链接有效。",
    change: "链接已使用过、已超过 24 小时，或更改已取消。您可以在设置中查看账号的地址。",
  },
  goOn: {
    otherAccount: message<{ email: string }>("该链接属于另一个账号。您在此处以 {{ email }} 登录。"),
    signIn: "登录",
    listen: "前往古兰经各章",
  },
};
