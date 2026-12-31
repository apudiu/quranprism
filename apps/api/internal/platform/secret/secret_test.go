package secret

import "testing"

func TestTokens(t *testing.T) {
	token, hash := New()
	other, _ := New()
	if len(token) != 64 || token == other || hash == token || Hash(token) != hash {
		t.Errorf("token %q, hash %q, another %q", token, hash, other)
	}
}
