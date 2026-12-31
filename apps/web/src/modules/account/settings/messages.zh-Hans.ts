import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "设置",
  language: {
    title: "语言",
  },
  guest: {
    text: "您尚未登录。收听不需要账号。",
    signIn: "登录",
    signUp: "注册账号",
  },
  account: {
    title: "账号",
    unreachable: "目前无法访问您的账号。",
    failed: "无法显示您的账号。",
    name: "姓名",
    email: "电子邮箱地址",
    password: "密码",
    hidden: "不显示",
    change: "更改",
    changeName: "更改姓名",
    changeEmail: "更改电子邮箱地址",
    changePassword: "更改密码",
    unconfirmed: "尚未确认。",
    confirm: "确认地址",
  },
  pending: {
    both: message<{ email: string }>(
      "正在更改为 {{ email }}。请打开我们发送到两个地址的邮件中的链接。",
    ),
    one: message<{ email: string }>(
      "正在更改为 {{ email }}。请打开我们发送到该地址的邮件中的链接。",
    ),
    keep: "保留旧地址",
    kept: "地址保持不变",
    failed: "更改未能取消。",
  },
  name: {
    save: "保存",
    saved: "姓名已保存",
  },
  password: {
    text: "之后您会在其他设备上退出登录，此处保持登录。",
    save: "保存密码",
    saved: "密码已更改",
  },
  emails: {
    title: "邮件",
    text: "何时给您发送邮件。与账号本身有关的邮件（例如新密码）始终会发送。",
    shared: "有人与您分享播放列表",
    reciter: "您播放列表中的某位诵读者不再可用",
    link: "您某个播放列表的公开链接被停用",
    failed: "无法显示您的选择。",
    notSaved: "未保存。",
  },
  signOut: {
    title: "退出登录",
    here: "在此处退出",
    everywhere: "在所有设备上退出",
    failed: "您仍处于登录状态。",
    askTitle: "在所有设备上退出登录？",
    askText: "您在此处也会退出登录，需要用密码重新登录。",
  },
};
