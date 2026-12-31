//go:build integration

package main

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/platform/storage/storagetest"
)

// answering is qp with somebody at the keyboard.
func answering(t *testing.T, answer string, args ...string) (string, error) {
	t.Helper()
	var out bytes.Buffer
	root := newRoot(commands())
	root.SilenceUsage = true
	root.SetArgs(args)
	root.SetIn(strings.NewReader(answer))
	root.SetOut(&out)
	root.SetErr(&out)
	err := root.ExecuteContext(t.Context())
	return out.String(), err
}

// S91: for somebody who cannot sign in.
func TestStaffHandOverAndErase(t *testing.T) {
	storagetest.Env(t)
	a := apptest.Start(t)
	a.SignUp("yusuf@b.test", "a password of mine")
	amina := a.SignUp("amina@b.test", "a password of mine")
	id := amina.Send(200, "GET", "/v1/me", nil)["id"].(string)
	a.Exec(`UPDATE users SET is_disabled = TRUE WHERE id = $1`, id)
	log := func(action string) string {
		return fmt.Sprint(a.Rows(`SELECT actor_kind, COALESCE(subject_id::TEXT, 'nobody'), COALESCE(changes ->> 'reason', 'none') FROM audit_log WHERE action = '` + action + `'`))
	}

	path := filepath.Join(t.TempDir(), "copy.zip")
	for name, args := range map[string][]string{
		"no reason": {"--id=" + id, "--reason= ", "--out=" + path}, "nobody": {"--id=" + uuid.NewString(), "--reason=mail 7", "--out=" + path},
		"an address": {"--id=amina@b.test", "--reason=mail 7", "--out=" + path}, "no file": {"--id=" + id, "--reason=mail 7"},
	} {
		if _, err := answering(t, "", append([]string{"user:export"}, args...)...); err == nil {
			t.Errorf("%s: it goes on", name)
		}
	}
	if _, err := os.Stat(path); err == nil || log("user.export") != "[]" {
		t.Errorf("refused, and there is a file or an entry: %s", log("user.export"))
	}
	if out, err := answering(t, "", "user:export", "--id="+id, "--reason=mail 7", "--out="+path); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("%v, %v", info, err)
	}
	r, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = r.Close() }()
	f, err := r.Open("data.json")
	if err != nil {
		t.Fatal(err)
	}
	if data, err := io.ReadAll(f); err != nil || !bytes.Contains(data, []byte("amina@b.test")) || !bytes.Contains(data, []byte(`"is_disabled": true`)) || bytes.Contains(data, []byte("yusuf")) {
		t.Errorf("%v: %s", err, data)
	}
	if got := log("user.export"); got != "[[cli "+id+" mail 7]]" {
		t.Errorf("the log says %s", got)
	}
	if _, err := answering(t, "", "user:export", "--id="+id, "--reason=mail 7", "--out="+path); err == nil {
		t.Error("it writes over a file")
	}

	there := func() int { return a.Count(`SELECT COUNT(*) FROM users`) }
	erase := []string{"user:erase", "--id=" + id, "--reason=mail 7"}
	for _, answer := range []string{"", "y\n", "yes\n", "yusuf@b.test\n"} {
		if out, err := answering(t, answer, erase...); err == nil || there() != 2 || !strings.Contains(out, "amina@b.test") {
			t.Errorf("answered %q: %v, %d left: %s", answer, err, there(), out)
		}
	}
	a.Grant("amina@b.test", "Admin", "group:update")
	a.Exec(`UPDATE users SET is_disabled = FALSE WHERE id = $1`, id)
	if _, err := answering(t, "amina@b.test\n", erase...); err == nil || there() != 2 {
		t.Errorf("the last administrator is erased: %v", err)
	}
	a.Exec(`DELETE FROM groups`)
	if out, err := answering(t, "Amina@b.test\n", erase...); err != nil || there() != 1 {
		t.Fatalf("%v, %d left: %s", err, there(), out)
	}
	if got := log("user.erase"); got != "[[cli nobody mail 7]]" {
		t.Errorf("the log says %s", got)
	}
	if got := log("user.export"); got != "[[cli nobody none]]" {
		t.Errorf("of the copy the log says %s", got)
	}
	if mail := a.Mail.Next(t, "amina@b.test"); !strings.Contains(mail.Subject, "is deleted") {
		t.Errorf("%q", mail.Subject)
	}
	for range 500 {
		if a.Count(`SELECT COUNT(*) FROM erasures`) == 0 {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Error("the erasure is never finished")
}
