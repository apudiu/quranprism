package auth

import (
	"errors"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

func TestLockedFor(t *testing.T) {
	// ages in minutes, newest first; a negative one was a success
	for name, tc := range map[string]struct {
		ages []float64
		want time.Duration
	}{
		"nobody tried":               {nil, 0},
		"nine failures":              {[]float64{0, 0, 0, 0, 0, 0, 0, 0, 0}, 0},
		"ten":                        {[]float64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, 15 * time.Minute},
		"some minutes ago":           {[]float64{5, 5, 5, 5, 5, 5, 5, 5, 5, 6}, 10 * time.Minute},
		"over":                       {[]float64{15, 15, 15, 15, 15, 15, 15, 15, 15, 15}, 0},
		"over a longer time":         {[]float64{1, 2, 3, 4, 5, 6, 7, 8, 9, 16.1}, 0},
		"all within fifteen minutes": {[]float64{1, 2, 3, 4, 5, 6, 7, 8, 9, 16}, 14 * time.Minute},
		"a success in between":       {[]float64{1, 1, 1, 1, -1, 1, 1, 1, 1, 1}, 0},
	} {
		last := make([]sqlcdb.LastLoginAttemptsRow, len(tc.ages))
		for i, minutes := range tc.ages {
			last[i] = sqlcdb.LastLoginAttemptsRow{Succeeded: minutes < 0, Age: max(minutes, -minutes) * 60}
		}
		if got := lockedFor(last); got != tc.want {
			t.Errorf("%s: locked for %v, want %v", name, got, tc.want)
		}
	}
}

// ACC-4 and S1. The bounds are characters below and bytes above.
func TestNewPassword(t *testing.T) {
	for name, tc := range map[string]struct{ password, code string }{
		"seven letters":               {strings.Repeat("a", 7), "password_too_short"},
		"eight":                       {strings.Repeat("a", 8), ""},
		"seven Arabic letters":        {strings.Repeat("ب", 7), "password_too_short"}, // 14 bytes
		"72 bytes":                    {strings.Repeat("a", 72), ""},
		"73 bytes":                    {strings.Repeat("a", 73), "password_too_long"},
		"37 Arabic letters, 74 bytes": {strings.Repeat("ب", 37), "password_too_long"},
	} {
		err := checkNewPassword("new_password", tc.password)
		var e *httperr.E
		if errors.As(err, &e) != (tc.code != "") || e != nil && (e.Code != tc.code || e.Status != 422 || e.Field != "body.new_password") {
			t.Errorf("%s: %+v, want %q", name, err, tc.code)
		}
		if tc.code == "" {
			if _, err := HashPassword(tc.password); err != nil {
				t.Errorf("%s: %v", name, err)
			}
		}
	}
}

func TestVerifyPassword(t *testing.T) {
	password := strings.Repeat("a", 72)
	hash, err := HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	for name, tc := range map[string]struct {
		password string
		want     bool
	}{
		"the password": {password, true}, "another": {"wrong", false}, "none": {"", false},
		// bcrypt alone would take it: it stops reading after 72 bytes.
		"the password and more": {password + "x", false},
	} {
		if got, err := VerifyPassword(tc.password, hash); err != nil || got != tc.want {
			t.Errorf("%s: %v, %v", name, got, err)
		}
	}
	if _, err := VerifyPassword(password, "no hash"); err == nil {
		t.Error("a broken hash passes as a wrong password")
	}
}

// The comparison that hides whether an account exists has to cost as much as a real one.
func TestHashOfNobodyCostsTheSame(t *testing.T) {
	if cost, err := bcrypt.Cost([]byte(hashOfNobody)); err != nil || cost != bcryptCost || cost < 12 {
		t.Errorf("cost %d, %v; want %d", cost, err, bcryptCost)
	}
}

func TestCheckEmail(t *testing.T) {
	for address, ok := range map[string]bool{
		"a@b.test": true, "a+b@c.example.org": true, "": false, "a": false, "a@": false, "@b": false,
		"Amina <a@b.test>": false, "a@b.test, c@d.test": false, "a@b.test\r\nBcc: c@d.test": false, "a\x00@b.test": false,
		strings.Repeat("a", 250) + "@b.test": false,
	} {
		if err := checkEmail("email", address); (err == nil) != ok {
			t.Errorf("%q: %v", address, err)
		}
	}
}

// Every mail is there in every language, with its link and nothing left to fill in.
func TestMailsInEveryLanguage(t *testing.T) {
	s := &Service{cfg: &config.Config{App: config.AppConfig{BaseURL: "https://qp.test"}}}
	for _, language := range user.UILanguages {
		for kind, page := range pages {
			w := mailWords[language][kind]
			if w.subject == "" || len(w.before) == 0 || w.button == "" || w.after == "" {
				t.Errorf("%s: words are missing in mail %d", language, kind)
			}
			if language != "en" && w.subject == mailWords["en"][kind].subject {
				t.Errorf("%s: mail %d is not translated", language, kind)
			}
			m, err := s.letter(kind, string(language), "a@b.test", "t0ken", "new@b.test")
			if err != nil {
				t.Fatal(err)
			}
			for _, body := range []string{m.Text, m.HTML} {
				if !strings.Contains(body, "https://qp.test"+page+"?token=t0ken") || strings.Contains(body, "{") {
					t.Errorf("%s: %s", language, body)
				}
				if strings.Contains(body, "new@b.test") != (kind == oldAddressMail) {
					t.Errorf("%s, mail %d: only the old address is told the new one: %s", language, kind, body)
				}
			}
		}
	}
	if m, err := s.letter(resetMail, "xx", "a@b.test", "t", ""); err != nil || m.Subject != mailWords["en"][resetMail].subject {
		t.Errorf("a language that we do not have: %v, %v", m, err)
	}
}
