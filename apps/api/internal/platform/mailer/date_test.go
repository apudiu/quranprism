package mailer

import (
	"strings"
	"testing"
	"time"
)

func TestDate(t *testing.T) {
	at := time.Date(2027, 1, 31, 23, 30, 0, 0, time.FixedZone("", 3600*-1)) // the 1st of February by UTC
	for language, want := range map[string]string{
		"en": "1 February 2027", "xx": "1 February 2027", "fr": "1er février 2027", "zh-Hans": "2027年2月1日", "fa": "۱ فوریه ۲۰۲۷", "bn": "১ ফেব্রুয়ারি ২০২৭",
	} {
		if got := Date(language, at); got != want {
			t.Errorf("%s: %q, want %q", language, got, want)
		}
	}
}

func TestALetterWithNothingToPress(t *testing.T) {
	l := letter
	l.Button, l.Foot = Link{}, nil
	m, err := l.Mail("a@b.test")
	if err != nil || strings.Contains(m.HTML, "href") || strings.Contains(m.Text, ":\n\n") || !strings.Contains(m.Text, "after") {
		t.Errorf("%v: %s %s", err, m.HTML, m.Text)
	}
}
