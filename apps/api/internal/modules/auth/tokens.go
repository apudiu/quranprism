package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
)

// newToken makes a random token of 256 bits, for a link or a cookie, and the hash of it,
// which is all that is stored (PRV-11).
func newToken() (token, hash string) {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // never fails: it ends the program instead
	token = hex.EncodeToString(b)
	return token, hashToken(token)
}

// hashToken needs no salt and no slow hash: nobody guesses 256 random bits.
func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
