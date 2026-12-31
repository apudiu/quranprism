import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  signUp: {
    title: "注册账号",
    listening: "收听不需要账号。",
    with: "有了账号，您可以在每台设备上使用：",
    playlists: "您的播放列表",
    bookmarks: "您的书签",
    history: "您上次收听到的位置",
    settings: "您的语言和设置",
    name: "姓名",
    nameHint: "我们在应用和邮件中对您的称呼。",
    emailHint: "我们会给您发送一封带有确认链接的邮件。",
    agree: "我已年满 16 周岁，并接受服务条款和隐私政策",
    agreeFirst: "请勾选此项以注册账号。",
    submit: "注册",
    taken: "此地址已有账号。请登录；如果忘记了密码，请设置新密码。",
    invalidEmail: "此地址无效。请检查是否有输入错误。",
    have: "已有账号？",
  },
  signIn: {
    title: "登录",
    submit: "登录",
    wrong: "电子邮箱地址或密码不正确。",
    locked: "密码错误次数过多。为了安全，需要等待一段时间才能登录。设置新密码后可以立即登录。",
    forgot: "忘记密码？",
    none: "还没有账号？",
    create: "注册一个",
  },
  forgot: {
    title: "设置新密码",
    text: "请输入您账号的电子邮箱地址。我们会给您发送设置新密码的链接。",
    submit: "发送链接",
    sentTitle: "请查看您的邮箱",
    sent: message<{ email: string }>(
      "如果 {{ email }} 有账号，邮件正在发送途中。其中的链接一小时内有效。",
    ),
    sentHint: "几分钟后仍未收到邮件？请查看垃圾邮件文件夹，并核对上面的地址。",
    another: "使用其他地址",
  },
};
