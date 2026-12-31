// Package texts reads the files of publishers, says what in them is unclear, and makes the
// segments of a text version (docs/prd/translation.md, ADR 0002). It knows no database.
//
// The one rule above all: what the publisher wrote stays as it came, byte for byte. Nothing
// here changes a letter, and nothing that can be read in two ways is decided here: it
// becomes a finding, and a person answers it.
package texts

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"unicode"
)

// Key is the address of an Ayah.
type Key struct{ Surah, Ayah int16 }

func (k Key) String() string { return fmt.Sprintf("%d:%d", k.Surah, k.Ayah) }

func (k Key) compare(o Key) int {
	return cmp.Or(cmp.Compare(k.Surah, o.Surah), cmp.Compare(k.Ayah, o.Ayah))
}

// The kinds of a Run.
const (
	KindText  = "text"  // the translation
	KindAdded = "added" // the translator's own words, with their brackets (TRA-12)
	KindNote  = "note"  // the sign that leads to a note: [1]
	KindLabel = "label" // a printed number of an Ayah
)

// TextRun is a piece of a text. The pieces of a text in a row are exactly that text.
type TextRun struct {
	Kind string `json:"k" enum:"text,added,note,label"`
	Text string `json:"s"`
}

// TextNote is one of the notes, taken out of the block that the publisher prints.
type TextNote struct {
	Marker string `json:"marker" doc:"The number as it is printed, without its brackets. Empty when it has none."`
	Text   string `json:"text"`
}

// Segment is what a translator wrote for one Ayah, or for several that belong together.
type Segment struct {
	Surah, From, To int16

	Raw      string // as received
	NotesRaw string // as received
	Runs     []TextRun
	Notes    []TextNote

	Spoken             string // what a narrator reads
	RawSHA             string // over Raw and NotesRaw
	SpokenSHA          string
	SpokenWithoutAdded string // its fingerprint, for a narrator who leaves out the added words
}

// NewSegment computes what follows from the text and its pieces. This is the only place.
func NewSegment(k Key, to int16, raw, notesRaw string, runs []TextRun, notes []TextNote) (Segment, error) {
	return newSegment(rulebook[Rules], k, to, raw, notesRaw, runs, notes)
}

func newSegment(by rules, k Key, to int16, raw, notesRaw string, runs []TextRun, notes []TextNote) (Segment, error) {
	s := Segment{Surah: k.Surah, From: k.Ayah, To: to, Raw: raw, NotesRaw: notesRaw, Runs: runs, Notes: notes}
	if err := checkRuns(raw, runs); err != nil {
		return s, fmt.Errorf("%s: %w", k, err)
	}
	s.Spoken = by.spoken(runs, true)
	if !visible(s.Spoken) {
		return s, fmt.Errorf("%s: %w", k, errNothingToRead)
	}
	s.RawSHA, s.SpokenSHA, s.SpokenWithoutAdded = rawFingerprint(raw, notesRaw), fingerprint(s.Spoken), fingerprint(by.spoken(runs, false))
	return s, nil
}

var (
	errNothingToRead = errors.New("without its signs there is nothing left to read")
	errNoKind        = errors.New("there is no such kind of a piece")
	errNotTheText    = errors.New("the pieces in a row are not the text")
)

func checkRuns(raw string, runs []TextRun) error {
	rest := raw
	for _, r := range runs {
		switch r.Kind {
		case KindText, KindAdded, KindNote, KindLabel:
		default:
			return errNoKind
		}
		var is bool
		if rest, is = strings.CutPrefix(rest, r.Text); !is || r.Text == "" {
			return errNotTheText
		}
	}
	if rest != "" {
		return errNotTheText
	}
	return nil
}

// Rules is the number of the rules by which this program makes segments. Each version
// remembers its own, and is checked by them each night. Whoever changes what is spoken, how a
// note is cut out, or how Whole counts, adds a number and leaves the old rules as they are:
// else every text that is there would be withdrawn as changed.
const Rules = 1

type rules struct {
	spoken func(runs []TextRun, withAdded bool) string
	notes  func(notesRaw string, notes []TextNote) bool // are they all of it, and as received?
}

var rulebook = map[int]rules{1: {spoken1, notes1}}

// KnowsRules says whether this program can check a text that was made by these rules.
func KnowsRules(number int) bool { _, ok := rulebook[number]; return ok }

// Spoken is the text without the signs of notes, printed numbers and the brackets around
// added words, with every run of white space as one blank and none at the ends. A bracket
// that is part of the translation itself stays.
func Spoken(runs []TextRun, withAdded bool) string { return rulebook[Rules].spoken(runs, withAdded) }

func spoken1(runs []TextRun, withAdded bool) string {
	var b strings.Builder
	for _, r := range runs {
		switch {
		case r.Kind == KindText:
			b.WriteString(r.Text)
		case r.Kind == KindAdded && withAdded:
			b.WriteString(strings.Map(func(c rune) rune {
				if bracketOf(c) != 0 {
					return -1
				}
				return c
			}, r.Text))
		}
	}
	return strings.Join(strings.FieldsFunc(b.String(), unicode.IsSpace), " ")
}

var (
	beforeMarker = regexp.MustCompile(`^[\s\p{Z}\p{Cf}]*[<` + openers + `]?[\s\p{Z}\p{Cf}]*$`)
	behindMarker = regexp.MustCompile(`^[\s\p{Z}\p{Cf}]*[>` + closers + `]?[\s\p{Z}]*[.)\-:–]?[\s\p{Z}]*$`)
)

// notes1: in the block as received nothing may be left between the notes but blanks and what
// stands around their numbers. A note may begin with a bracket itself, so each place where
// its text could begin is tried.
func notes1(rest string, notes []TextNote) bool {
	if len(notes) == 0 {
		return !visible(rest)
	}
	n := notes[0]
	if n.Marker != "" {
		at := strings.Index(rest, n.Marker)
		if at < 0 || !beforeMarker.MatchString(rest[:at]) {
			return false
		}
		rest = rest[at+len(n.Marker):]
	}
	tried := 0
	for at, c := range rest + "." { // the last one is the end
		if unicode.IsSpace(c) {
			continue
		}
		between := rest[:at]
		if n.Marker == "" && visible(between) || n.Marker != "" && !behindMarker.MatchString(between) || tried == 8 {
			return false
		}
		if after, is := strings.CutPrefix(rest[at:], n.Text); is && notes1(after, notes[1:]) {
			return true
		}
		tried++
	}
	return false
}

func fingerprint(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// rawFingerprint puts a NUL between the two, which no text can hold: else a word could move
// from one to the other and nobody would see it. The database computes the same.
func rawFingerprint(raw, notesRaw string) string { return fingerprint(raw + "\x00" + notesRaw) }

// Verify computes everything of a stored segment anew, by the rules that it was made by, and
// names what differs: the place and what it is, never a word of it.
func Verify(s Segment, by int) (wrong []string) {
	if !KnowsRules(by) {
		return []string{fmt.Sprintf("this program does not know the rules %d", by)}
	}
	want, err := newSegment(rulebook[by], Key{s.Surah, s.From}, s.To, s.Raw, s.NotesRaw, s.Runs, s.Notes)
	if err != nil {
		return []string{err.Error()}
	}
	for _, c := range []struct{ what, is, should string }{
		{"the spoken text", s.Spoken, want.Spoken},
		{"the fingerprint of the text", s.RawSHA, want.RawSHA},
		{"the fingerprint of the spoken text", s.SpokenSHA, want.SpokenSHA},
		{"the fingerprint without the added words", s.SpokenWithoutAdded, want.SpokenWithoutAdded},
	} {
		if c.is != c.should {
			wrong = append(wrong, fmt.Sprintf("%d:%d: %s is another one", s.Surah, s.From, c.what))
		}
	}
	if !rulebook[by].notes(s.NotesRaw, s.Notes) {
		wrong = append(wrong, fmt.Sprintf("%d:%d: the notes are not those that were received", s.Surah, s.From))
	}
	return wrong
}

// Whole is the fingerprint over all segments of a version, in their order: one that is
// missing, added or exchanged as a whole changes it. It also covers the pieces and the notes,
// which listeners are shown and which the three fingerprints of a segment do not hold.
func Whole(segments []Segment) string {
	h := sha256.New()
	for _, s := range segments {
		_, _ = fmt.Fprintf(h, "%d:%d-%d %s %s %s\n", s.Surah, s.From, s.To, s.RawSHA, s.SpokenSHA, s.SpokenWithoutAdded)
		for _, r := range s.Runs {
			_, _ = fmt.Fprintf(h, "%s %d:%s\n", r.Kind, len(r.Text), r.Text)
		}
		for _, n := range s.Notes {
			_, _ = fmt.Fprintf(h, "%d:%s %d:%s\n", len(n.Marker), n.Marker, len(n.Text), n.Text)
		}
	}
	return hex.EncodeToString(h.Sum(nil))
}

// visible is the function is_visible of the database.
func visible(s string) bool { return strings.ContainsFunc(s, isVisible) }

func isVisible(r rune) bool { return !unicode.IsSpace(r) && !unicode.Is(unseen, r) }

var unseen = &unicode.RangeTable{
	R16: []unicode.Range16{
		{0x0000, 0x0020, 1}, {0x007F, 0x00A0, 1}, {0x00AD, 0x00AD, 1}, {0x034F, 0x034F, 1}, {0x061C, 0x061C, 1}, {0x115F, 0x1160, 1},
		{0x1680, 0x1680, 1}, {0x17B4, 0x17B5, 1}, {0x180B, 0x180F, 1}, {0x2000, 0x200F, 1}, {0x2028, 0x202F, 1}, {0x205F, 0x206F, 1},
		{0x2800, 0x2800, 1}, {0x3000, 0x3000, 1}, {0x3164, 0x3164, 1}, {0xFE00, 0xFE0F, 1}, {0xFEFF, 0xFEFF, 1}, {0xFFA0, 0xFFA0, 1}, {0xFFF0, 0xFFFB, 1},
	},
	R32: []unicode.Range32{{0x13430, 0x1343F, 1}, {0x1BCA0, 0x1BCA3, 1}, {0x1D173, 0x1D17A, 1}, {0xE0000, 0xE0FFF, 1}},
}
