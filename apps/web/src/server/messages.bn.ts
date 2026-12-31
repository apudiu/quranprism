import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  app: {
    description: "আয়াত ধরে ধরে কুরআন শুনুন: প্রথমে আরবি, তারপর আপনার বেছে নেওয়া অনুবাদ, সবই মানুষের কণ্ঠে।",
  },
  offline: {
    title: "আপনি অফলাইনে আছেন",
    text: "এই পাতার জন্য সংযোগ দরকার। আপনার সংযোগ দেখে নিয়ে আবার চেষ্টা করুন।",
    again: "আবার চেষ্টা করুন",
  },
  failed: {
    title: "কিছু একটা সমস্যা হয়েছে",
    text: "এই পাতাটি তৈরি করা যায়নি। একটু পরে আবার চেষ্টা করুন।",
  },
  link: {
    noScript: "আপনার ব্রাউজারে জাভাস্ক্রিপ্ট চালু করে ইমেইলের লিংকটি আবার খুলুন।",
  },
};
