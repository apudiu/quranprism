import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  shell: {
    brand: "quranprism",
    pageTitle: message<{ page: string }>("{{ page }} · quranprism"),
    navigation: "منوی اصلی",
    skipToContent: "رفتن به محتوا",
    toTop: "بازگشت به بالا",
    loading: "در حال بارگذاری…",
    tryAgain: "تلاش دوباره",
    menu: "منو",
    more: "بیشتر",
    account: "حساب کاربری",
    accountMenu: message<{ name: string }>("حساب کاربری {{ name }}"),
    signOut: "خروج از حساب",
    signOutFailed: "خروج از حساب انجام نشد.",
    language: "زبان",
    languageFailed: message<{ language: string }>(
      "نمایش صفحه به زبان {{ language }} ممکن نشد. اتصال اینترنت خود را بررسی کنید.",
    ),
    pageFailedTitle: "مشکلی پیش آمد",
    pageFailed: "این صفحه از کار افتاد.",
    partFailed: "نمایش این بخش ممکن نشد.",
    promise: "رایگان و بدون تبلیغات.",
    noScript:
      "شنیدن به جاوااسکریپت نیاز دارد. آن را در مرورگر خود فعال و صفحه را دوباره بارگذاری کنید.",
  },
  session: {
    leftOpen:
      "در اینجا از حساب خود خارج شده‌اید، اما سرور پاسخ نداد و این خروج تأیید نشد. پیش از آنکه کس دیگری از این مرورگر استفاده کند، دوباره تلاش کنید.",
    signedOut: "از حساب خود خارج شده‌اید.",
  },
  search: {
    label: "جست‌وجو",
    example: "سوره یا آیه، مانند ۲:۲۵۵",
  },
  nav: {
    home: "سوره‌ها",
    search: "جست‌وجو",
    playlists: "فهرست‌های پخش",
    bookmarks: "نشان‌ها",
    history: "تاریخچه",
    settings: "تنظیمات",
    sources: "منابع",
    donate: "کمک مالی",
    sponsors: "حامیان",
    privacy: "سیاست حفظ حریم خصوصی",
    terms: "شرایط استفاده",
    signIn: "ورود",
    signUp: "ساخت حساب کاربری",
  },
  notFound: {
    title: "صفحه پیدا نشد",
    text: "در این نشانی صفحه‌ای نیست. شاید جابه‌جا شده باشد یا پیوند کامل نباشد.",
    home: "رفتن به همهٔ سوره‌ها",
  },
  ui: {
    close: "بستن",
    cancel: "انصراف",
    more: "بیشتر",
    tryAgain: "تلاش دوباره",
    working: "در حال انجام",
    slow: "بیشتر از معمول طول کشیده است.",
    loadFailed: "بارگذاری انجام نشد.",
    refreshFailed: "به‌روزرسانی انجام نشد. اطلاعات قبلی نمایش داده می‌شود.",
    partFailed: "این بخش از صفحه بارگذاری نشد.",
    reload: "بارگذاری دوبارهٔ صفحه",
    notices: "پیام‌ها",
    theme: "پوسته",
    themeSystem: "مطابق دستگاه",
    themeLight: "روشن",
    themeDark: "تیره",
    show: "نمایش",
    hide: "پنهان کردن",
    required: "این بخش را پر کنید.",
    requiredTick: "برای ادامه، این گزینه را علامت بزنید.",
    requiredChoice: "یکی را انتخاب کنید.",
    invalid: "این مقدار را بررسی کنید. به این شکل قابل استفاده نیست.",
    invalidEmail: "نشانی ایمیل کامل را وارد کنید، مانند name@example.com.",
    noLongerOffered: "دیگر ارائه نمی‌شود",
    problems: {
      one: message<{ count: string }>("{{ count }} مورد برای اصلاح"),
      other: message<{ count: string }>("{{ count }} مورد برای اصلاح"),
    },
    unsaved: "تغییرات ذخیره‌نشده",
    stillSaving: "آخرین تغییر شما هنوز در حال ذخیره شدن است.",
    readingAgain: "در حال بررسی تغییرات.",
    notReadAgain: "خواندن دوباره ممکن نشد.",
    gone: "این مورد دیگر وجود ندارد.",
    changedTo: message<{ value: string }>(
      "مقدار کنونی {{ value }} است. نوشتهٔ شما حفظ شده و هنگام ذخیره جایگزین آن می‌شود.",
    ),
    changedMeanwhile:
      "این مقدار پس از باز کردن شما تغییر کرده است. نوشتهٔ شما حفظ شده و هنگام ذخیره جایگزین آن می‌شود.",
    nothing: "خالی",
    quoted: message<{ text: string }>("«{{ text }}»"),
    useThis: "استفاده از این مقدار",
    showAll: "نمایش همه",
    showLess: "نمایش کمتر",
    fieldsChanged: {
      one: message<{ count: string }>(
        "{{ count }} بخش پس از باز کردن شما تغییر کرده است. پیش از ذخیره آن را ببینید.",
      ),
      other: message<{ count: string }>(
        "{{ count }} بخش پس از باز کردن شما تغییر کرده است. پیش از ذخیره هر کدام را ببینید.",
      ),
    },
    saved: "ذخیره شد",
    discarded: "تغییرات کنار گذاشته شد",
    save: "ذخیره",
    discard: "کنار گذاشتن",
    leaveTitle: "بدون ذخیره خارج می‌شوید؟",
    leaveText: "آنچه در این صفحه نوشته‌اید ذخیره نشده است و با خروج از بین می‌رود.",
    leaveSavingTitle: "هنگام ذخیره خارج می‌شوید؟",
    leaveSavingText:
      "ممکن است ذخیره انجام شود، اما نتیجه را نخواهید دید. آنچه پس از آن نوشته‌اید از بین می‌رود.",
    savingTitle: "در حال ذخیره",
    savingText: "پس از رسیدن پاسخ می‌توانید این را ببندید. حداکثر ۳۰ ثانیه طول می‌کشد.",
    leave: "خروج",
    stay: "ماندن",
    typeToConfirm: message<{ value: string }>("برای تأیید، {{ value }} را بنویسید"),
    typedWrong: "یکسان نیست. بررسی کنید و دوباره تلاش کنید.",
  },
  errors: {
    network: "ارتباط با سرور برقرار نشد. اتصال اینترنت خود را بررسی کنید.",
    noAnswer: "سرور به‌موقع پاسخ نداد.",
    unreadable: "پاسخ خوانده نشد. اگر این شبکه از شما ورود می‌خواهد، نخست وارد آن شوید.",
    signedOut: "نشست شما تأیید نشد. دوباره وارد شوید.",
    forbidden: "شما اجازهٔ این کار را ندارید.",
    notFound: "این مورد وجود ندارد یا حذف شده است.",
    conflict: "با چیزی که پیش‌تر ذخیره شده ناسازگار است.",
    changedMeanwhile:
      "این مورد پس از باز کردن شما تغییر کرده است. پیش از ادامه دوباره آن را ببینید.",
    changedNotSent:
      "چیزی فرستاده نشد، چون این مورد تغییر کرده است. اگر هنوز درست است، دکمه را دوباره بزنید.",
    invalid: "بخشی از آنچه وارد کردید پذیرفته نشد.",
    tooMany: "تعداد تلاش‌ها بیش از حد است.",
    unavailable: "سرور مشغول است.",
    unexpected: "مشکلی از سوی ما پیش آمد.",
    unexpectedReference: message<{ reference: string }>(
      "مشکلی از سوی ما پیش آمد. شمارهٔ پیگیری: {{ reference }}.",
    ),
    maybeSaved: "ممکن است با این حال ذخیره شده باشد. پیش از ذخیرهٔ دوباره بررسی کنید.",
    notSent: "ذخیره نشد، چون تغییر دیگری هنوز در حال ذخیره بود. دوباره تلاش کنید.",
    waitAMoment: "کمی بعد دوباره تلاش کنید.",
    waitSeconds: {
      one: message<{ count: string }>("{{ count }} ثانیهٔ دیگر دوباره تلاش کنید."),
      other: message<{ count: string }>("{{ count }} ثانیهٔ دیگر دوباره تلاش کنید."),
    },
    waitMinutes: {
      one: message<{ count: string }>("{{ count }} دقیقهٔ دیگر دوباره تلاش کنید."),
      other: message<{ count: string }>("{{ count }} دقیقهٔ دیگر دوباره تلاش کنید."),
    },
    accountDisabled: "این حساب غیرفعال شده است.",
    emailNotVerified:
      "نخست نشانی ایمیل خود را تأیید کنید. پیوند آن در ایمیلی است که برایتان فرستادیم.",
  },
};
