package logger

import (
	"bytes"
	"errors"
	"log/slog"
	"strings"
	"testing"
)

// PRV-10: wherever an address stands, also in an error of a library or in the message.
func TestAddressesAreMasked(t *testing.T) {
	for _, production := range []bool{true, false} {
		for _, address := range []string{"amina.k+1@mail.example.com", "o'brien@b.test", "نور@b.test", "a/b@b.test", "amina%40b.test"} {
			var out bytes.Buffer
			log := newTo(&out, production)
			log.Error("not sent to <"+address+">", "err", errors.New("550 no such user "+address), "to", address)
			log.With("to", address).Debug("x")
			log.Info("x", slog.Group("mail", "to", []string{address}))
			name := address[:strings.IndexAny(address, "@%")]
			if s := out.String(); strings.Contains(s, name) || !strings.Contains(s, "***") {
				t.Errorf("production %v: %q is in the log:\n%s", production, name, s)
			}
		}
		var out bytes.Buffer
		const trace = "/go/pkg/mod/github.com/danielgtaylor/huma/v2@v2.41.0/huma.go:1223"
		newTo(&out, production).Info("x", "trace", trace, "to", "a@mail.b.test")
		if s := out.String(); !strings.Contains(s, trace) || !strings.Contains(s, "***@mail.b.test") {
			t.Errorf("too much is masked: %s", s)
		}
	}
}

// PRV-10: the names count, in every format, in groups and in what With adds.
func TestSecretsAreNotLogged(t *testing.T) {
	for _, production := range []bool{true, false} {
		var out bytes.Buffer
		log := newTo(&out, production)
		for _, key := range []string{
			"password", "password_confirmation", "current_password", "new_password",
			"token", "refresh_token", "access_token", "cookie", "Set-Cookie", "Authorization",
		} {
			log.Info("x", key, "hunter2")
			log.With(key, "hunter2").Info("x")
			log.Info("x", slog.Group("request", key, "hunter2"))
		}
		if strings.Contains(out.String(), "hunter2") {
			t.Errorf("production %v: a secret is in the log:\n%s", production, &out)
		}
		out.Reset()
		log.Info("x", "email_kind", "verify")
		if !strings.Contains(out.String(), "verify") {
			t.Errorf("production %v: what is no secret is gone too: %s", production, &out)
		}
	}
}
