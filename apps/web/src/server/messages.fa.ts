import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  app: {
    description:
      "قرآن را آیه به آیه بشنوید: نخست عربی و سپس ترجمه‌هایی که برمی‌گزینید، همه با صدای انسان.",
  },
  offline: {
    title: "آفلاین هستید",
    text: "این صفحه به اینترنت نیاز دارد. اتصال خود را بررسی کنید و دوباره تلاش کنید.",
    again: "تلاش دوباره",
  },
  failed: {
    title: "مشکلی پیش آمد",
    text: "این صفحه ساخته نشد. کمی بعد دوباره تلاش کنید.",
  },
  link: {
    noScript: "جاوااسکریپت را در مرورگر خود فعال کنید و پیوند ایمیل را دوباره باز کنید.",
  },
};
