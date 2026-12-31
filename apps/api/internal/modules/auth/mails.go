package auth

import (
	"fmt"
	"net/url"
	"strings"

	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
)

// These mails belong to the safety of an account: nobody can switch them off, and they come in
// the language of the account (LOC-9). None repeats the name somebody signed up with: with
// it, anybody could send words of their own to any address.

type mailKind int

const (
	verificationMail mailKind = iota
	resetMail
	oldAddressMail
	newAddressMail
)

// pages of the web app that take the token.
var pages = map[mailKind]string{
	verificationMail: "/verify-email", resetMail: "/reset-password",
	oldAddressMail: "/confirm-email-change", newAddressMail: "/confirm-email-change",
}

// letter writes one of them. newEmail is only for the one to the old address.
func (s *Service) letter(kind mailKind, language, to, token, newEmail string) (mailer.Mail, error) {
	w, ok := mailWords[user.UILanguage(language)][kind]
	if !ok {
		w = mailWords[user.DefaultUILanguage][kind]
	}
	before := make([]string, len(w.before))
	for i, p := range w.before {
		before[i] = strings.ReplaceAll(p, "{address}", mailer.Isolate(newEmail))
	}
	m, err := mailer.Letter{
		Language: language, Subject: w.subject, Before: before, After: []string{w.after},
		Button: mailer.Link{Words: w.button, URL: s.cfg.App.BaseURL + pages[kind] + "?" + url.Values{"token": {token}}.Encode()},
	}.Mail(to)
	if err != nil {
		return m, fmt.Errorf("auth: write mail: %w", err)
	}
	return m, nil
}

type words struct {
	subject string
	before  []string
	button  string
	after   string
}

// Drafts, apart from English: docs/i18n-review.md.
var mailWords = map[user.UILanguage]map[mailKind]words{
	"en": {
		verificationMail: {
			"Confirm your QuranPrism email address",
			[]string{"Open this link to confirm your email address."},
			"Confirm the address",
			"It works once and for 24 hours. If you did not create an account at QuranPrism, ignore this email.",
		},
		resetMail: {
			"Choose a new QuranPrism password",
			[]string{"Somebody asked for a new password for your account. Open this link to choose one."},
			"Choose a password",
			"It works once and for 1 hour. If it was not you, ignore this email: your password stays as it is.",
		},
		oldAddressMail: {
			"Confirm that your QuranPrism email address changes",
			[]string{
				"Somebody who is signed in to your account asked to change its email address to {address}.",
				"If it was you, open this link. The new address has to be confirmed as well.",
			},
			"Confirm the change",
			"It works once and for 24 hours. If it was not you, do not open it, and change your password.",
		},
		newAddressMail: {
			"Confirm your new QuranPrism email address",
			[]string{"Open this link to use this address for your account. The old address has to confirm the change as well."},
			"Confirm the address",
			"It works once and for 24 hours. If you did not ask for this, ignore this email.",
		},
	},
	"fr": {
		verificationMail: {
			"Confirmez votre adresse e-mail QuranPrism",
			[]string{"Ouvrez ce lien pour confirmer votre adresse e-mail."},
			"Confirmer l’adresse",
			"Il ne fonctionne qu’une fois, pendant 24 heures. Si vous n’avez pas créé de compte sur QuranPrism, ignorez cet e-mail.",
		},
		resetMail: {
			"Choisissez un nouveau mot de passe QuranPrism",
			[]string{"Un nouveau mot de passe a été demandé pour votre compte. Ouvrez ce lien pour le choisir."},
			"Choisir un mot de passe",
			"Il ne fonctionne qu’une fois, pendant 1 heure. Si la demande ne vient pas de vous, ignorez cet e-mail : votre mot de passe ne change pas.",
		},
		oldAddressMail: {
			"Confirmez le changement de votre adresse e-mail QuranPrism",
			[]string{
				"Une personne connectée à votre compte a demandé à remplacer son adresse e-mail par {address}.",
				"Si c’était vous, ouvrez ce lien. La nouvelle adresse doit aussi être confirmée.",
			},
			"Confirmer le changement",
			"Il ne fonctionne qu’une fois, pendant 24 heures. Si ce n’était pas vous, ne l’ouvrez pas et changez votre mot de passe.",
		},
		newAddressMail: {
			"Confirmez votre nouvelle adresse e-mail QuranPrism",
			[]string{"Ouvrez ce lien pour utiliser cette adresse avec votre compte. L’ancienne adresse doit aussi confirmer le changement."},
			"Confirmer l’adresse",
			"Il ne fonctionne qu’une fois, pendant 24 heures. Si vous n’avez rien demandé, ignorez cet e-mail.",
		},
	},
	"zh-Hans": {
		verificationMail: {
			"请确认您的 QuranPrism 邮箱地址",
			[]string{"请打开此链接，确认您的邮箱地址。"},
			"确认邮箱地址",
			"链接只能使用一次，24 小时内有效。如果您没有注册 QuranPrism 账号，请忽略此邮件。",
		},
		resetMail: {
			"设置新的 QuranPrism 密码",
			[]string{"有人为您的账号申请了新密码。请打开此链接设置新密码。"},
			"设置密码",
			"链接只能使用一次，1 小时内有效。如果不是您本人申请的，请忽略此邮件，您的密码不会改变。",
		},
		oldAddressMail: {
			"请确认更换 QuranPrism 邮箱地址",
			[]string{
				"有人登录了您的账号，并申请将邮箱地址更换为 {address}。",
				"如果是您本人，请打开此链接。新地址也需要确认。",
			},
			"确认更换",
			"链接只能使用一次，24 小时内有效。如果不是您本人，请不要打开，并立即更改密码。",
		},
		newAddressMail: {
			"请确认您新的 QuranPrism 邮箱地址",
			[]string{"请打开此链接，将此地址用于您的账号。旧地址也需要确认这次更换。"},
			"确认邮箱地址",
			"链接只能使用一次，24 小时内有效。如果您没有提出申请，请忽略此邮件。",
		},
	},
	"fa": {
		verificationMail: {
			"نشانی ایمیل خود را در QuranPrism تأیید کنید",
			[]string{"برای تأیید نشانی ایمیل خود این پیوند را باز کنید."},
			"تأیید نشانی",
			"این پیوند یک بار و تا ۲۴ ساعت کار می‌کند. اگر در QuranPrism حساب نساخته‌اید، این ایمیل را نادیده بگیرید.",
		},
		resetMail: {
			"گذرواژهٔ تازه‌ای برای QuranPrism انتخاب کنید",
			[]string{"برای حساب شما گذرواژهٔ تازه‌ای درخواست شده است. برای انتخاب آن این پیوند را باز کنید."},
			"انتخاب گذرواژه",
			"این پیوند یک بار و تا ۱ ساعت کار می‌کند. اگر شما درخواست نکرده‌اید، این ایمیل را نادیده بگیرید؛ گذرواژهٔ شما تغییر نمی‌کند.",
		},
		oldAddressMail: {
			"تغییر نشانی ایمیل خود را در QuranPrism تأیید کنید",
			[]string{
				"کسی که وارد حساب شما شده، خواسته است نشانی ایمیل آن به {address} تغییر کند.",
				"اگر شما بوده‌اید، این پیوند را باز کنید. نشانی تازه هم باید تأیید شود.",
			},
			"تأیید تغییر",
			"این پیوند یک بار و تا ۲۴ ساعت کار می‌کند. اگر شما نبوده‌اید، آن را باز نکنید و گذرواژهٔ خود را عوض کنید.",
		},
		newAddressMail: {
			"نشانی ایمیل تازهٔ خود را در QuranPrism تأیید کنید",
			[]string{"برای استفاده از این نشانی در حساب خود این پیوند را باز کنید. نشانی پیشین هم باید این تغییر را تأیید کند."},
			"تأیید نشانی",
			"این پیوند یک بار و تا ۲۴ ساعت کار می‌کند. اگر شما درخواست نکرده‌اید، این ایمیل را نادیده بگیرید.",
		},
	},
	"bn": {
		verificationMail: {
			"আপনার QuranPrism ইমেইল ঠিকানা নিশ্চিত করুন",
			[]string{"আপনার ইমেইল ঠিকানা নিশ্চিত করতে এই লিংকটি খুলুন।"},
			"ঠিকানা নিশ্চিত করুন",
			"লিংকটি একবারই কাজ করে, ২৪ ঘণ্টা পর্যন্ত। আপনি QuranPrism-এ অ্যাকাউন্ট না খুলে থাকলে এই ইমেইল উপেক্ষা করুন।",
		},
		resetMail: {
			"নতুন QuranPrism পাসওয়ার্ড দিন",
			[]string{"আপনার অ্যাকাউন্টের জন্য নতুন পাসওয়ার্ড চাওয়া হয়েছে। তা দিতে এই লিংকটি খুলুন।"},
			"পাসওয়ার্ড দিন",
			"লিংকটি একবারই কাজ করে, ১ ঘণ্টা পর্যন্ত। আপনি না চেয়ে থাকলে এই ইমেইল উপেক্ষা করুন, আপনার পাসওয়ার্ড আগের মতোই থাকবে।",
		},
		oldAddressMail: {
			"আপনার QuranPrism ইমেইল ঠিকানা বদল নিশ্চিত করুন",
			[]string{
				"আপনার অ্যাকাউন্টে সাইন ইন করা কেউ এর ইমেইল ঠিকানা বদলে {address} করতে চেয়েছেন।",
				"আপনি হলে এই লিংকটি খুলুন। নতুন ঠিকানাটিও নিশ্চিত করতে হবে।",
			},
			"বদল নিশ্চিত করুন",
			"লিংকটি একবারই কাজ করে, ২৪ ঘণ্টা পর্যন্ত। আপনি না হলে এটি খুলবেন না, আর আপনার পাসওয়ার্ড বদলে ফেলুন।",
		},
		newAddressMail: {
			"আপনার নতুন QuranPrism ইমেইল ঠিকানা নিশ্চিত করুন",
			[]string{"এই ঠিকানাটি আপনার অ্যাকাউন্টে ব্যবহার করতে এই লিংকটি খুলুন। পুরোনো ঠিকানা থেকেও বদলটি নিশ্চিত করতে হবে।"},
			"ঠিকানা নিশ্চিত করুন",
			"লিংকটি একবারই কাজ করে, ২৪ ঘণ্টা পর্যন্ত। আপনি এটি না চেয়ে থাকলে এই ইমেইল উপেক্ষা করুন।",
		},
	},
}
