import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  fields: {
    email: "ইমেইল ঠিকানা",
    emailExample: "name@example.com",
    password: "পাসওয়ার্ড",
    currentPassword: "বর্তমান পাসওয়ার্ড",
    newPassword: "নতুন পাসওয়ার্ড",
    passwordHint: "অন্তত ৮টি অক্ষর। পরপর কয়েকটি শব্দ মনে রাখা সহজ।",
    passwordTooShort: "অন্তত ৮টি অক্ষর দিন।",
    passwordTooLong: "পাসওয়ার্ডটি বেশি লম্বা।",
    passwordWrong: "এটি আপনার বর্তমান পাসওয়ার্ড নয়।",
  },
  again: {
    send: "ইমেইলটি আবার পাঠান",
    sent: "পাঠানো হয়েছে। কয়েক মিনিট লাগতে পারে; স্প্যাম ফোল্ডারেও দেখুন।",
    failed: "ইমেইল পাঠানো যায়নি।",
    inSeconds: {
      one: message<{ count: string }>("{{ count }} সেকেন্ড পরে আবার পাঠাতে পারবেন।"),
      other: message<{ count: string }>("{{ count }} সেকেন্ড পরে আবার পাঠাতে পারবেন।"),
    },
    inMinutes: {
      one: message<{ count: string }>("{{ count }} মিনিট পরে আবার পাঠাতে পারবেন।"),
      other: message<{ count: string }>("{{ count }} মিনিট পরে আবার পাঠাতে পারবেন।"),
    },
  },
  unconfirmed: {
    title: "আগে আপনার ইমেইল ঠিকানা নিশ্চিত করুন",
    text: message<{ email: string }>(
      "আমরা {{ email }} ঠিকানায় একটি ইমেইল পাঠিয়েছি। তাতে থাকা লিংকটি খুলুন, তারপর এখানে ফিরে আসুন।",
    ),
    told: "আপনার ইমেইল ঠিকানা এখনও নিশ্চিত হয়নি। আগের মতোই শুনতে পারবেন। নাম বদলানোর মতো কিছু কাজের আগে ঠিকানা নিশ্চিত করতে হবে।",
    confirm: "এখনই নিশ্চিত করুন",
  },
  change: {
    title: "ইমেইল ঠিকানা বদলান",
    both: "আমরা পুরোনো ও নতুন দুই ঠিকানাতেই একটি করে লিংক পাঠাব। দুটিই নিশ্চিত হলে ঠিকানা বদলাবে।",
    one: "আমরা নতুন ঠিকানায় একটি লিংক পাঠাব। সেটি খুলে নিশ্চিত করলে ঠিকানা বদলাবে।",
    new: "নতুন ইমেইল ঠিকানা",
    submit: "লিংক পাঠান",
    sent: "ইমেইল পাঠানো হয়েছে",
    same: "এটিই আপনার বর্তমান ঠিকানা।",
    taken: "এই ঠিকানায় আগে থেকেই একটি অ্যাকাউন্ট আছে।",
    invalid: "ঠিকানাটি কাজ করছে না। বানান দেখে নিন।",
  },
};
