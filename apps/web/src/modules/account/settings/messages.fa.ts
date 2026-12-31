import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "تنظیمات",
  language: {
    title: "زبان",
  },
  guest: {
    text: "وارد حساب نشده‌اید. برای گوش کردن به حساب نیاز ندارید.",
    signIn: "ورود",
    signUp: "ساخت حساب کاربری",
  },
  account: {
    title: "حساب کاربری",
    unreachable: "دسترسی به حساب شما ممکن نشد.",
    failed: "نمایش حساب شما ممکن نشد.",
    name: "نام",
    email: "نشانی ایمیل",
    password: "گذرواژه",
    hidden: "نمایش داده نمی‌شود",
    change: "تغییر",
    changeName: "تغییر نام",
    changeEmail: "تغییر نشانی ایمیل",
    changePassword: "تغییر گذرواژه",
    unconfirmed: "هنوز تأیید نشده است.",
    confirm: "تأیید کنید",
  },
  pending: {
    both: message<{ email: string }>(
      "در حال تغییر به {{ email }}. پیوندهای ایمیل‌هایی را که به هر دو نشانی فرستادیم باز کنید.",
    ),
    one: message<{ email: string }>(
      "در حال تغییر به {{ email }}. پیوند ایمیلی را که به آنجا فرستادیم باز کنید.",
    ),
    keep: "نگه داشتن نشانی پیشین",
    kept: "نشانی همان که بود ماند",
    failed: "تغییر لغو نشد.",
  },
  name: {
    save: "ذخیره",
    saved: "نام ذخیره شد",
  },
  password: {
    text: "سپس در دستگاه‌های دیگر خود خارج می‌شوید و اینجا وارد می‌مانید.",
    save: "ذخیرهٔ گذرواژه",
    saved: "گذرواژه تغییر کرد",
  },
  emails: {
    title: "ایمیل‌ها",
    text: "چه هنگام برایتان ایمیل بفرستیم. آنچه به خود حساب مربوط است، مانند گذرواژهٔ تازه، همیشه فرستاده می‌شود.",
    shared: "کسی فهرست پخشی را با شما هم‌رسانی کند",
    reciter: "قاری یکی از فهرست‌های پخش شما دیگر در دسترس نباشد",
    link: "پیوند عمومی یکی از فهرست‌های پخش شما غیرفعال شود",
    failed: "نمایش انتخاب‌های شما ممکن نشد.",
    notSaved: "ذخیره نشد.",
  },
  signOut: {
    title: "خروج از حساب",
    here: "خروج در اینجا",
    everywhere: "خروج در همه‌جا",
    failed: "هنوز وارد حساب هستید.",
    askTitle: "در همهٔ دستگاه‌ها خارج می‌شوید؟",
    askText: "در اینجا هم خارج می‌شوید و با گذرواژه دوباره وارد می‌شوید.",
  },
};
