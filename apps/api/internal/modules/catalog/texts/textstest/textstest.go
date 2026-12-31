// Package textstest makes files of a translation for tests. All words in them are invented:
// no real translation stands in this repository.
package textstest

import (
	"encoding/xml"
	"fmt"
	"math/rand/v2"
	"strings"
	"unicode"

	"github.com/apudiu/quranprism/api/internal/modules/content"
)

// Ayah is a row of a file.
type Ayah struct {
	Surah, Number int16
	Text, Notes   string
}

// Whole is a text for every Ayah, about as long as the Arabic. The same seed makes the same
// text. Some have added words, some have notes.
func Whole(seed uint64) []Ayah {
	pinned, err := content.Pinned()
	if err != nil {
		panic(err)
	}
	r := rand.New(rand.NewPCG(seed, 1)) //nolint:gosec // words for tests
	out := make([]Ayah, len(pinned))
	for i, p := range pinned {
		letters := 0
		for _, c := range p.Text {
			if unicode.IsLetter(c) {
				letters++
			}
		}
		var b strings.Builder
		var notes []string
		for n := 0; b.Len() < letters*3/2+4; n++ {
			if n > 0 {
				b.WriteByte(' ')
			}
			switch r.IntN(20) {
			case 0:
				fmt.Fprintf(&b, "[%s %s]", Word(r), Word(r))
			case 1:
				notes = append(notes, fmt.Sprintf("[%d] %s %s.", len(notes)+1, Word(r), Word(r)))
				fmt.Fprintf(&b, "%s[%d]", Word(r), len(notes))
			default:
				b.WriteString(Word(r))
			}
		}
		out[i] = Ayah{p.Surah, p.Number, b.String() + ".", strings.Join(notes, "\n ")}
	}
	return out
}

// Word is an invented one, of five letters and more, so that it is none of the small words
// by which a language is known.
func Word(r *rand.Rand) string {
	var b strings.Builder
	for range 3 + r.IntN(2) {
		b.WriteByte("bdfgklmnprstvz"[r.IntN(14)])
		b.WriteByte("aeiou"[r.IntN(5)])
	}
	return b.String()
}

// Set changes one row and gives the rows back.
func Set(rows []Ayah, surah, number int16, change func(*Ayah)) []Ayah {
	for i := range rows {
		if rows[i].Surah == surah && rows[i].Number == number {
			change(&rows[i])
			return rows
		}
	}
	panic("no such Ayah")
}

// CSV writes the rows as QuranEnc does.
func CSV(id, version, released string, rows []Ayah) []byte {
	var b strings.Builder
	b.WriteString("\"Translation Info:\r\n#---------------------------\r\n# Translation of the meanings of nothing\r\n# Language: French\r\n")
	fmt.Fprintf(&b, "# Translation ID: %s\r\n# Source: https://example.org\r\n# URL: https://example.org/%s\r\n# Last update: %s (v%s-csv.1)\r\n", id, id, released, version)
	b.WriteString("#---------------------------\",,,,\r\nid,sura,aya,translation,footnotes\r\n")
	for i, r := range rows {
		fmt.Fprintf(&b, "%d,%d,%d,%s,%s\r\n", i+1, r.Surah, r.Number, quoted(r.Text), quoted(r.Notes))
	}
	return []byte(b.String())
}

func quoted(s string) string { return `"` + strings.ReplaceAll(s, `"`, `""`) + `"` }

// XML writes them as QuranEnc does.
func XML(id, version, released string, rows []Ayah) []byte {
	var b strings.Builder
	fmt.Fprintf(&b, "<translation_root>\r\n\r\n<meta>\r\n<title>Translation of the meanings of nothing</title>\r\n<language>French</language>\r\n<id>%s</id>\r\n"+
		"<source>https://example.org</source>\r\n<updated_at>%s (v%s-xml.1)</updated_at>\r\n</meta>\r\n<sura_list>\r\n", id, released, version)
	for i, r := range rows {
		if i == 0 || rows[i-1].Surah != r.Surah {
			if i > 0 {
				b.WriteString("</sura>\r\n")
			}
			fmt.Fprintf(&b, "<sura number=\"%d\">\r\n", r.Surah)
		}
		fmt.Fprintf(&b, "<aya number=\"%d\">\r\n<translation>%s</translation>\r\n<footnotes>%s</footnotes>\r\n</aya>\r\n", r.Number, wrapped(r.Text), wrapped(r.Notes))
	}
	b.WriteString("</sura>\r\n</sura_list>\r\n</translation_root>\r\n")
	return []byte(b.String())
}

func wrapped(s string) string {
	if s == "" {
		return ""
	}
	if strings.Contains(s, "]]>") {
		var b strings.Builder
		_ = xml.EscapeText(&b, []byte(s))
		return b.String()
	}
	return "<![CDATA[" + s + "]]>"
}
