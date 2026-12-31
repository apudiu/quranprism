import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  fields: {
    email: "电子邮箱地址",
    emailExample: "name@example.com",
    password: "密码",
    currentPassword: "当前密码",
    newPassword: "新密码",
    passwordHint: "至少 8 个字符。连续几个词语更容易记住。",
    passwordTooShort: "请使用至少 8 个字符。",
    passwordTooLong: "此密码过长。",
    passwordWrong: "这不是您当前的密码。",
  },
  again: {
    send: "重新发送邮件",
    sent: "已发送。邮件可能需要几分钟才能到达，也请查看垃圾邮件文件夹。",
    failed: "邮件未能发送。",
    inSeconds: {
      other: message<{ count: string }>("{{ count }} 秒后可以重新发送。"),
    },
    inMinutes: {
      other: message<{ count: string }>("{{ count }} 分钟后可以重新发送。"),
    },
  },
  unconfirmed: {
    title: "请先确认您的电子邮箱地址",
    text: message<{ email: string }>(
      "我们已向 {{ email }} 发送了一封邮件。请打开其中的链接，然后回到这里。",
    ),
    told: "您的电子邮箱地址尚未确认。您可以照常收听。更改姓名等操作需要先确认地址。",
    confirm: "立即确认",
  },
  change: {
    title: "更改电子邮箱地址",
    both: "我们会向您的旧地址和新地址各发送一个链接。两者都确认后才会更改。",
    one: "我们会向新地址发送一个链接。您打开链接确认后才会更改。",
    new: "新的电子邮箱地址",
    submit: "发送链接",
    sent: "邮件已发送",
    same: "这已经是您的地址。",
    taken: "此地址已用于一个账号。",
    invalid: "此地址无效。请检查是否有输入错误。",
  },
};
