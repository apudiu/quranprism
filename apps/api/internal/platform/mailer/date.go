package mailer

import (
	"strconv"
	"strings"
	"time"
)

// months of the Gregorian calendar. Drafts: docs/i18n-review.md.
var months = map[string][12]string{
	"en": {"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"},
	"fr": {"janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"},
	"fa": {"ژانویه", "فوریه", "مارس", "آوریل", "مه", "ژوئن", "ژوئیه", "اوت", "سپتامبر", "اکتبر", "نوامبر", "دسامبر"},
	"bn": {"জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"},
}

// digits of the languages that are not written with 0 to 9.
var digits = map[string]string{"fa": "۰۱۲۳۴۵۶۷۸۹", "bn": "০১২৩৪৫৬৭৮৯"}

// Date is a day in words, by UTC: nobody knows where the reader is.
func Date(language string, t time.Time) string {
	t = t.UTC()
	number := func(n int) string {
		s := strconv.Itoa(n)
		if own := []rune(digits[language]); len(own) == 10 {
			s = strings.Map(func(r rune) rune { return own[r-'0'] }, s)
		}
		return s
	}
	if language == "zh-Hans" {
		return number(t.Year()) + "年" + number(int(t.Month())) + "月" + number(t.Day()) + "日"
	}
	names, ok := months[language]
	if !ok {
		names = months["en"]
	}
	day := number(t.Day())
	if language == "fr" && t.Day() == 1 {
		day = "1er"
	}
	return day + " " + names[t.Month()-1] + " " + number(t.Year())
}
