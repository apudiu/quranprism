package catalog

import (
	"os"
	"regexp"
	"testing"
)

// A constraint with another name than here would answer 500 instead of saying what is wrong.
func TestTheConstraintsWithAnAnswerExist(t *testing.T) {
	var raw []byte
	for _, name := range []string{"20261231120000_create_catalog.sql", "20261231140000_create_text_versions.sql", "20261231150000_create_recitation.sql"} {
		one, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		raw = append(raw, one...)
	}
	// PostgreSQL makes the names that end in _fkey itself, and the integration tests break those.
	own := regexp.MustCompile(`_fkey$`)
	for name := range byConstraint {
		if !own.MatchString(name) && !regexp.MustCompile(`\b`+name+`\b`).Match(raw) {
			t.Errorf("the migration has no %s", name)
		}
	}
}

func TestISBN(t *testing.T) {
	for in, want := range map[string]string{
		"978-0-306-40615-7": "9780306406157", "0-306-40615-2": "0306406152", "0 8044 2957 x": "080442957X", "": "",
	} {
		if got, err := isbnOf(in); err != nil || got != want {
			t.Errorf("%q: %q, %v", in, got, err)
		}
	}
	for _, in := range []string{"9780306406158", "0306406153", "080442957", "X804429570", "97803064061570", "978030640615X", "abcdefghij", "٠٣٠٦٤٠٦١٥٢"} {
		if got, err := isbnOf(in); err == nil {
			t.Errorf("%q counts as %q", in, got)
		}
	}
}

func TestTheTagOfALanguage(t *testing.T) {
	for tag, want := range map[string]bool{
		"en": true, "zh-Hans": true, "es-419": true, "nb": true, "iw": false, "EN": false, "zh-hans": false, "xx": false, "english": false, "": false,
	} {
		if got := isTag(tag); got != want {
			t.Errorf("%q: %v", tag, got)
		}
	}
}
