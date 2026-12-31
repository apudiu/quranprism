package auth

import (
	"errors"
	"fmt"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

const (
	bcryptCost       = 12 // at least 12 (ACC-4)
	passwordMinRunes = 8  // ACC-4
	passwordMaxBytes = 72 // bcrypt reads no more (settled as S1)

	// hashOfNobody belongs to no password. A sign-in to an address without an account is
	// compared with it, so that it takes as long as any other.
	hashOfNobody = "$2a$12$mFCeS38D/ebUa0Vobqm4seCdspq6UVncOt2mwZNxrhS.d0cYw9ANW"
)

// checkNewPassword names the field, which is not the same in every form.
func checkNewPassword(field, s string) error {
	if utf8.RuneCountInString(s) < passwordMinRunes {
		return httperr.InvalidAs("password_too_short", field, fmt.Sprintf("the password needs at least %d characters", passwordMinRunes))
	}
	if len(s) > passwordMaxBytes {
		return httperr.InvalidAs("password_too_long", field,
			"the password is too long: at most 72 bytes, which is 72 plain letters and fewer of other scripts")
	}
	return nil
}

// HashPassword returns the bcrypt hash of a password that checkNewPassword let through.
func HashPassword(plain string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(plain), bcryptCost)
	if err != nil {
		return "", fmt.Errorf("auth: hash: %w", err)
	}
	return string(b), nil
}

// VerifyPassword says whether plain belongs to hash. An error means a broken hash.
func VerifyPassword(plain, hash string) (bool, error) {
	err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(plain))
	if errors.Is(err, bcrypt.ErrMismatchedHashAndPassword) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("auth: verify: %w", err)
	}
	// bcrypt compares only the first 72 bytes, so that a longer text would fit as well.
	return len(plain) <= passwordMaxBytes, nil
}
