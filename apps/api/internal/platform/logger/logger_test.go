package logger

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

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
