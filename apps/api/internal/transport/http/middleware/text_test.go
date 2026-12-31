package middleware

import (
	"errors"
	"io"
	"strings"
	"testing"
	"testing/iotest"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

func TestTextInJSON(t *testing.T) {
	for body, refused := range map[string]bool{
		`{"a":"b"}`:                  false,
		`{"a":"\\u0000"}`:            false, // a backslash, and then plain letters
		`{"a":"\\\u0000"}`:           true,
		`{"a":"\u0000"}`:             true,
		`{"\u0000":1}`:               true,
		`{"a":"\u000\u0000"}`:        true,
		`{"a":"\u0001\u00000"}`:      true,
		`{"a":"\u0001 u0000"}`:       false,
		"{\"a\":\"\x00\"}":           true,
		"{\"a\":\"é€😀\uFFFD!\"}":     false,
		"{\"a\":\"\xff\"}":           true,
		"{\"a\":\"\uFFFD\xe2\x82\"}": true, // the beginning of a character, and no end
		"{\"a\":\"\xed\xa0\x80\"}":   true, // half of a pair, as UTF-16 has them
		"\"\xe2\x82":                 true,
	} {
		for name, source := range map[string]io.Reader{
			"at once": strings.NewReader(body), "byte by byte": iotest.OneByteReader(strings.NewReader(body)),
		} {
			got, err := io.ReadAll(&storableJSON{ReadCloser: io.NopCloser(source)})
			var e *httperr.E
			if errors.As(err, &e) != refused || !refused && string(got) != body {
				t.Errorf("%s, %s: %v, want refused %v", body, name, err, refused)
			}
		}
	}
}
