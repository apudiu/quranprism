// Package secret makes the random tokens of links and cookies. Only their hashes are stored
// (PRV-11).
package secret

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
)

// New makes a random token of 256 bits and the hash of it.
func New() (token, hash string) {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // never fails: it ends the program instead
	token = hex.EncodeToString(b)
	return token, Hash(token)
}

// Hash needs no salt and is not slow: nobody guesses 256 random bits.
func Hash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
