import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "সেটিংস",
  language: {
    title: "ভাষা",
  },
  guest: {
    text: "আপনি সাইন ইন করেননি। শুনতে অ্যাকাউন্ট লাগে না।",
    signIn: "সাইন ইন",
    signUp: "অ্যাকাউন্ট খুলুন",
  },
  account: {
    title: "অ্যাকাউন্ট",
    unreachable: "আপনার অ্যাকাউন্টে পৌঁছানো যায়নি।",
    failed: "আপনার অ্যাকাউন্ট দেখানো যায়নি।",
    name: "নাম",
    email: "ইমেইল ঠিকানা",
    password: "পাসওয়ার্ড",
    hidden: "দেখানো হয় না",
    change: "বদলান",
    changeName: "নাম বদলান",
    changeEmail: "ইমেইল ঠিকানা বদলান",
    changePassword: "পাসওয়ার্ড বদলান",
    unconfirmed: "এখনও নিশ্চিত হয়নি।",
    confirm: "নিশ্চিত করুন",
  },
  pending: {
    both: message<{ email: string }>(
      "{{ email }}-এ বদলানো হচ্ছে। দুই ঠিকানায় পাঠানো ইমেইলের লিংকগুলো খুলুন।",
    ),
    one: message<{ email: string }>("{{ email }}-এ বদলানো হচ্ছে। সেখানে পাঠানো ইমেইলের লিংকটি খুলুন।"),
    keep: "পুরোনো ঠিকানাই রাখুন",
    kept: "ঠিকানা আগের মতোই রইল",
    failed: "বদলটি বাতিল হয়নি।",
  },
  name: {
    save: "সংরক্ষণ করুন",
    saved: "নাম সংরক্ষিত হয়েছে",
  },
  password: {
    text: "এরপর অন্য ডিভাইসগুলোতে আপনি সাইন আউট হবেন, এখানে সাইন ইন থাকবেন।",
    save: "পাসওয়ার্ড সংরক্ষণ করুন",
    saved: "পাসওয়ার্ড বদলেছে",
  },
  emails: {
    title: "ইমেইল",
    text: "কখন আপনাকে ইমেইল পাঠানো হবে। অ্যাকাউন্ট সম্পর্কিত ইমেইল, যেমন নতুন পাসওয়ার্ড, সবসময় আসবে।",
    shared: "কেউ আপনার সঙ্গে প্লেলিস্ট শেয়ার করলে",
    reciter: "আপনার কোনো প্লেলিস্টের ক্বারী আর পাওয়া না গেলে",
    link: "আপনার কোনো প্লেলিস্টের পাবলিক লিংক বন্ধ করা হলে",
    failed: "আপনার পছন্দগুলো দেখানো যায়নি।",
    notSaved: "সংরক্ষিত হয়নি।",
  },
  signOut: {
    title: "সাইন আউট",
    here: "এখানে সাইন আউট করুন",
    everywhere: "সব জায়গায় সাইন আউট করুন",
    failed: "আপনি এখনও সাইন ইন আছেন।",
    askTitle: "সব ডিভাইসে সাইন আউট করবেন?",
    askText: "এখানেও সাইন আউট হবেন, আর পাসওয়ার্ড দিয়ে আবার সাইন ইন করবেন।",
  },
};
