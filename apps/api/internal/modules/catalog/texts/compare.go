package texts

import (
	"slices"
	"strings"
	"unicode"
)

// What differs between two versions of a passage, the gravest first. A new recording is
// needed for `spoken` alone (TRA-15).
const (
	ChangeSpoken = "spoken" // other words to read
	ChangeText   = "text"   // the text, but not what is read: a bracket, a blank
	ChangeNotes  = "notes"  // only notes and their numbers
)

// Change is a passage that is not the same in two versions. Both sides cover the same Ayahs,
// with more than one segment where one version joins what the other does not.
type Change struct {
	Surah, From, To int16
	Kind            string
	WithAdded       bool // what a narrator reads who reads the added words is another text
	WithoutAdded    bool // and the same for one who leaves them out
	Before, After   []Segment
	RangesDiffer    bool
}

// Compare walks through two complete versions side by side.
func Compare(before, after []Segment) []Change {
	var out []Change
	for i, j := 0, 0; i < len(before) && j < len(after); {
		c := Change{Surah: before[i].Surah, From: before[i].From}
		endI, endJ := i+1, j+1
		for before[endI-1].To != after[endJ-1].To { // until both end at the same Ayah
			if before[endI-1].To < after[endJ-1].To {
				endI++
			} else {
				endJ++
			}
		}
		c.Before, c.After, c.To = before[i:endI], after[j:endJ], before[endI-1].To
		i, j = endI, endJ
		if c.look() {
			out = append(out, c)
		}
	}
	return out
}

func (c *Change) look() bool {
	c.RangesDiffer = len(c.Before) != len(c.After)
	if c.RangesDiffer {
		// A recording belongs to a range, so it does not fit any more, whatever the words are.
		c.Kind, c.WithAdded, c.WithoutAdded = ChangeSpoken, true, true
		return true
	}
	for i, b := range c.Before {
		a := c.After[i]
		if a.From != b.From || a.To != b.To {
			c.RangesDiffer, c.WithAdded, c.WithoutAdded, c.Kind = true, true, true, ChangeSpoken
			return true
		}
		c.WithAdded = c.WithAdded || a.SpokenSHA != b.SpokenSHA
		c.WithoutAdded = c.WithoutAdded || a.SpokenWithoutAdded != b.SpokenWithoutAdded
		switch {
		case c.WithAdded || c.WithoutAdded:
			c.Kind = ChangeSpoken
		case a.RawSHA == b.RawSHA && slices.Equal(a.Runs, b.Runs):
		case withoutNotes(a.Runs) != withoutNotes(b.Runs):
			c.Kind = ChangeText
		case c.Kind == "":
			c.Kind = ChangeNotes
		}
	}
	return c.Kind != ""
}

func withoutNotes(runs []TextRun) string {
	var b strings.Builder
	for _, r := range runs {
		if r.Kind != KindNote {
			b.WriteString(r.Text)
		}
	}
	return b.String()
}

// TextPiece is a part of two texts laid over each other. Those that are same or removed are the
// old text in a row, those that are same or added the new one.
type TextPiece struct {
	Op   string `json:"op" enum:"same,removed,added"`
	Text string `json:"text"`
}

// maxCells limits the work for one passage. Beyond it the middle counts as exchanged.
const maxCells = 4_000_000

// Differences compares two texts word by word.
func Differences(before, after string) []TextPiece {
	a, b := wordsOf(before), wordsOf(after)
	head := 0
	for head < len(a) && head < len(b) && a[head] == b[head] {
		head++
	}
	tail := 0
	for tail < len(a)-head && tail < len(b)-head && a[len(a)-1-tail] == b[len(b)-1-tail] {
		tail++
	}
	var out []TextPiece
	add := func(op, text string) {
		if text == "" {
			return
		}
		if n := len(out); n > 0 && out[n-1].Op == op {
			out[n-1].Text += text
			return
		}
		out = append(out, TextPiece{op, text})
	}
	add("same", strings.Join(a[:head], ""))
	x, y := a[head:len(a)-tail], b[head:len(b)-tail]
	if len(x)*len(y) > maxCells {
		add("removed", strings.Join(x, ""))
		add("added", strings.Join(y, ""))
	} else {
		// longest[i][j] is the length of the longest common run of words of x[i:] and y[j:].
		longest := make([][]int32, len(x)+1)
		for i := range longest {
			longest[i] = make([]int32, len(y)+1)
		}
		for i := len(x) - 1; i >= 0; i-- {
			for j := len(y) - 1; j >= 0; j-- {
				if x[i] == y[j] {
					longest[i][j] = longest[i+1][j+1] + 1
				} else {
					longest[i][j] = max(longest[i+1][j], longest[i][j+1])
				}
			}
		}
		i, j := 0, 0
		for i < len(x) || j < len(y) {
			switch {
			case i < len(x) && j < len(y) && x[i] == y[j]:
				add("same", x[i])
				i, j = i+1, j+1
			case j == len(y) || i < len(x) && longest[i+1][j] >= longest[i][j+1]:
				add("removed", x[i])
				i++
			default:
				add("added", y[j])
				j++
			}
		}
	}
	add("same", strings.Join(a[len(a)-tail:], ""))
	return out
}

// wordsOf cuts a text into words, runs of white space, and single other signs. A sign of
// Chinese is a word of its own.
func wordsOf(s string) []string {
	class := func(r rune) int {
		switch {
		case unicode.IsSpace(r):
			return 1
		case unicode.Is(unicode.Han, r):
			return 0
		case unicode.IsLetter(r), unicode.IsDigit(r), unicode.IsMark(r), r == '\u200C', r == '\u200D':
			return 2
		}
		return 0
	}
	var out []string
	from, last := 0, -1
	for i, r := range s {
		c := class(r)
		if i > 0 && (c == 0 || c != last) {
			out = append(out, s[from:i])
			from = i
		}
		last = c
	}
	if s != "" {
		out = append(out, s[from:])
	}
	return out
}
