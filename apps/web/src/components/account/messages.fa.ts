import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  fields: {
    email: "نشانی ایمیل",
    emailExample: "name@example.com",
    password: "گذرواژه",
    currentPassword: "گذرواژهٔ کنونی",
    newPassword: "گذرواژهٔ تازه",
    passwordHint: "دست‌کم ۸ نویسه. چند واژهٔ پشت سر هم را آسان به یاد می‌سپارید.",
    passwordTooShort: "دست‌کم ۸ نویسه به کار ببرید.",
    passwordTooLong: "این گذرواژه بیش از حد بلند است.",
    passwordWrong: "این گذرواژهٔ کنونی شما نیست.",
  },
  again: {
    send: "فرستادن دوبارهٔ ایمیل",
    sent: "فرستاده شد. شاید چند دقیقه طول بکشد؛ پوشهٔ هرزنامه را هم ببینید.",
    failed: "ایمیل فرستاده نشد.",
    inSeconds: {
      one: message<{ count: string }>("{{ count }} ثانیهٔ دیگر می‌توانید دوباره بفرستید."),
      other: message<{ count: string }>("{{ count }} ثانیهٔ دیگر می‌توانید دوباره بفرستید."),
    },
    inMinutes: {
      one: message<{ count: string }>("{{ count }} دقیقهٔ دیگر می‌توانید دوباره بفرستید."),
      other: message<{ count: string }>("{{ count }} دقیقهٔ دیگر می‌توانید دوباره بفرستید."),
    },
  },
  unconfirmed: {
    title: "نخست نشانی ایمیل خود را تأیید کنید",
    text: message<{ email: string }>(
      "ایمیلی به {{ email }} فرستادیم. پیوند آن را باز کنید و سپس به اینجا برگردید.",
    ),
    told: "نشانی ایمیل شما هنوز تأیید نشده است. مانند همیشه می‌توانید گوش کنید. برخی کارها، مانند تغییر نام، پس از تأیید ممکن است.",
    confirm: "اکنون تأیید کنید",
  },
  change: {
    title: "تغییر نشانی ایمیل",
    both: "یک پیوند به نشانی پیشین و یکی به نشانی تازه می‌فرستیم. تغییر پس از تأیید هر دو انجام می‌شود.",
    one: "پیوندی به نشانی تازه می‌فرستیم. تغییر پس از باز کردن و تأیید آن انجام می‌شود.",
    new: "نشانی ایمیل تازه",
    submit: "فرستادن پیوند",
    sent: "ایمیل فرستاده شد",
    same: "این همان نشانی کنونی شماست.",
    taken: "این نشانی پیش‌تر برای حسابی به کار رفته است.",
    invalid: "این نشانی درست نیست. املای آن را بررسی کنید.",
  },
};
