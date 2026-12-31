package texts

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The shapes of brackets. The wide ones are those of Chinese.
const (
	square = '['
	round  = '('
)

// bracketOf is the shape of a bracket, or 0 for every other character.
func bracketOf(r rune) rune {
	switch r {
	case '[', ']', '［', '］':
		return square
	case '(', ')', '（', '）':
		return round
	}
	return 0
}

func opens(r rune) bool { return r == '[' || r == '［' || r == '(' || r == '（' }

// UnclearPlace is something in a text or its notes that can be read in more than one way. Whoever
// answers takes one of the choices.
type UnclearPlace struct {
	In      string   `json:"in" enum:"text,notes"`
	At      int      `json:"at" doc:"How many characters (Unicode code points) stand before it."`
	Sign    string   `json:"sign" doc:"What stands there."`
	Why     string   `json:"why" enum:"number_without_note,number_twice,bare_number,sign,open_bracket,closing_bracket,printed_number,note_twice,note_inside_line,note_bare_number,notes_without_number"`
	Choices []string `json:"choices"`

	from, to int // bytes of it
	until    int // for a bracket: where the added words end, or for a closing one where they begin
	number   string
}

// Choices beside the kinds of a Run.
const (
	ChoiceKeep = "as_it_is" // there is only one way to go on, and somebody has to have seen it
)

// span is a piece of a text that is not plain, by its bytes.
type span struct {
	from, to int
	kind     string
}

// reading is what a text holds without any answer: what is certain, and the places that are not.
type reading struct {
	raw, notesRaw string
	spans         []span // certain
	rounds        []span // words in round brackets, for which one answer covers the whole file
	starts        []noteStart
	places        []UnclearPlace // those of the notes first
}

// noteStart is where a note begins in the block of notes.
type noteStart struct {
	at, text int
	marker   string
}

// A number in brackets: "[2]", "( 12 )". \p{Nd} are the digits of all scripts.
var (
	bracketed   = regexp.MustCompile(`[\[［]\s*(\p{Nd}{1,3})\s*[\]］]|[(（]\s*(\p{Nd}{1,3})\s*[)）]`)
	superscript = regexp.MustCompile(`[¹²³⁰⁴-⁹]+|[*†‡]+`)
	// At the beginning of a line of notes: "1.", "1)", "1 -", or a raised number.
	bareStart = regexp.MustCompile(`^(?:(\p{Nd}{1,3})\s*[.)\-:–]|([¹²³⁰⁴-⁹]+|[*†‡]+))`)
	// At the beginning of a text: the number of its Ayah, or from one to another.
	printed = regexp.MustCompile(`^\s*[(（]?(\p{Nd}{1,3})(?:\s*[-–—]\s*(\p{Nd}{1,3}))?\s*[)）]?(?:[.:)\-–](?:\s|$))?`)
)

// number is the value of digits in any script, or -1.
func number(s string) int {
	n := 0
	for _, r := range s {
		d := digit(r)
		if d < 0 {
			return -1
		}
		n = n*10 + d
	}
	if s == "" {
		return -1
	}
	return n
}

func digit(r rune) int {
	if i := strings.IndexRune("⁰¹²³⁴⁵⁶⁷⁸⁹", r); i >= 0 {
		return utf8.RuneCountInString("⁰¹²³⁴⁵⁶⁷⁸⁹"[:i])
	}
	if !unicode.Is(unicode.Nd, r) {
		return -1
	}
	// The digits of a script stand in a row from 0 to 9, and its row begins at a zero.
	n := 0
	for z := r - 1; unicode.Is(unicode.Nd, z) && n < 9; z-- {
		n++
	}
	if v, err := strconv.Atoi(string(r)); err == nil {
		return v
	}
	return n
}

// shaped is a number in brackets: its value and the shape around it.
type shaped struct {
	number int
	shape  rune
}

// read finds out what is certain about the text of an Ayah and its notes, and what is not.
func read(k Key, to int16, raw, notesRaw string) reading {
	r := reading{raw: raw, notesRaw: notesRaw}
	notes, maybe := r.readNotes()
	taken := r.readLabel(k, to, slices.Concat(notes, maybe))

	// Numbers in brackets. One is the sign of a note if there is a note of that number
	// (contracts, 4), in the same brackets, and it stands there once.
	found := bracketed.FindAllStringSubmatchIndex(raw, -1)
	times := map[shaped]int{}
	of := func(m []int) (shaped, string) {
		if m[2] >= 0 {
			return shaped{number(raw[m[2]:m[3]]), square}, raw[m[2]:m[3]]
		}
		return shaped{number(raw[m[4]:m[5]]), round}, raw[m[4]:m[5]]
	}
	for _, m := range found {
		s, _ := of(m)
		times[s]++
	}
	numbers := make([]bool, len(raw)) // the brackets of these are no brackets of words
	for _, m := range found {
		if m[0] < taken {
			continue
		}
		s, digits := of(m)
		other := shaped{s.number, square + round - s.shape}
		sure := slices.Contains(notes, s)
		choices := []string{KindNote, KindAdded}
		if s.shape == round {
			choices = []string{KindNote, KindAdded, KindText}
		}
		why := ""
		switch {
		case sure && times[s] == 1:
			r.spans = append(r.spans, span{m[0], m[1], KindNote})
		case sure:
			why = "number_twice"
		case s.shape == square, slices.Contains(maybe, s), slices.Contains(notes, other), slices.Contains(maybe, other),
			slices.ContainsFunc(notes, func(n shaped) bool { return n.shape == round }):
			why = "number_without_note"
		default:
			continue // round brackets around a number, like those around words
		}
		for i := m[0]; i < m[1]; i++ {
			numbers[i] = true
		}
		if why != "" {
			r.place(UnclearPlace{In: "text", Why: why, Choices: choices, from: m[0], to: m[1], number: digits})
		}
	}
	for _, m := range superscript.FindAllStringIndex(raw, -1) {
		why := "sign"
		if number(raw[m[0]:m[1]]) >= 0 {
			why = "bare_number"
		}
		r.place(UnclearPlace{In: "text", Why: why, Choices: []string{KindNote, KindText}, from: m[0], to: m[1]})
	}
	r.readBrackets(taken, numbers)
	r.finish()
	return r
}

func (r *reading) place(p UnclearPlace) { r.places = append(r.places, p) }

// finish puts the places in order and says where they are for somebody who counts characters.
func (r *reading) finish() {
	slices.SortStableFunc(r.places, func(a, b UnclearPlace) int {
		if a.In != b.In {
			return strings.Compare(a.In, b.In) // notes before text
		}
		return a.from - b.from
	})
	for i := range r.places {
		p := &r.places[i]
		in := r.raw
		if p.In == "notes" {
			in = r.notesRaw
		}
		p.At, p.Sign = utf8.RuneCountInString(in[:p.from]), in[p.from:p.to]
	}
}

// readBrackets finds the words in brackets. Those in square ones are the translator's own.
// What round ones mean differs from one publisher to another, and is asked once for a file.
func (r *reading) readBrackets(from int, numbers []bool) {
	type open struct{ at, len int }
	waiting := map[rune][]open{}
	var signs []int // where any bracket stands, to say how far an open one goes
	type stray struct {
		at, len int
		opens   bool
		shape   rune
	}
	var strays []stray
	for i, c := range r.raw {
		shape := bracketOf(c)
		if shape == 0 || i < from || numbers[i] {
			continue
		}
		n := utf8.RuneLen(c)
		signs = append(signs, i)
		if opens(c) {
			waiting[shape] = append(waiting[shape], open{i, n})
			continue
		}
		stack := waiting[shape]
		if len(stack) == 0 {
			strays = append(strays, stray{i, n, false, shape})
			continue
		}
		o := stack[len(stack)-1]
		waiting[shape] = stack[:len(stack)-1]
		s := span{o.at, i + n, KindAdded}
		if shape == square {
			r.spans = append(r.spans, s)
		} else {
			r.rounds = append(r.rounds, s)
		}
	}
	for shape, stack := range waiting {
		for _, o := range stack {
			strays = append(strays, stray{o.at, o.len, true, shape})
		}
	}
	for _, s := range strays {
		p := UnclearPlace{In: "text", Why: "open_bracket", Choices: []string{KindAdded, KindText}, from: s.at, to: s.at + s.len, until: len(r.raw)}
		at, _ := slices.BinarySearch(signs, s.at)
		if s.opens {
			if at+1 < len(signs) {
				p.until = signs[at+1]
			}
		} else {
			p.Why, p.until = "closing_bracket", from
			if at > 0 {
				before := signs[at-1]
				_, n := utf8.DecodeRuneInString(r.raw[before:])
				p.until = before + n
			}
		}
		r.place(p)
	}
}

// readLabel looks for the number of the Ayah printed in front of it. It could also be a
// number that belongs to the text, so it is a question.
func (r *reading) readLabel(k Key, to int16, notes []shaped) (end int) {
	from, last := printedRange(k, r.raw)
	if from == 0 || from == last && int16(from) != k.Ayah || int16(last) > max(to, k.Ayah)+40 {
		return 0
	}
	m := printed.FindStringIndex(r.raw)
	begin := len(r.raw) - len(strings.TrimLeftFunc(r.raw, unicode.IsSpace))
	end = begin + len(strings.TrimRightFunc(r.raw[begin:m[1]], unicode.IsSpace))
	choices := []string{KindLabel, KindText}
	if slices.ContainsFunc(notes, func(n shaped) bool { return n.number == from }) {
		choices = append(choices, KindNote)
	}
	r.place(UnclearPlace{In: "text", Why: "printed_number", Choices: choices, from: begin, to: end})
	return end
}

// printedRange is what a text begins with when that is the number of its Ayah, or a range
// that holds it: "40-42." in front of 74:40.
func printedRange(k Key, raw string) (from, to int) {
	m := printed.FindStringSubmatch(raw)
	if m == nil {
		return 0, 0
	}
	from = number(m[1])
	if to = from; m[2] != "" {
		to = number(m[2])
	}
	if from > int(k.Ayah) || int(k.Ayah) > to || from < 1 {
		return 0, 0
	}
	return from, to
}

// readNotes finds where each note begins: at a number at the beginning of a line. It gives
// the numbers that are certain, and those that depend on an answer.
func (r *reading) readNotes() (sure, maybe []shaped) {
	if !visible(r.notesRaw) {
		return nil, nil
	}
	raw := r.notesRaw
	last := 0
	var shape rune
	begun := false
	for at := 0; at <= len(raw); {
		line := raw[at:]
		if n := strings.IndexByte(line, '\n'); n >= 0 {
			line = line[:n]
		}
		begin := at + len(line) - len(strings.TrimLeftFunc(line, unicode.IsSpace))
		rest := raw[begin : at+len(line)]
		inside := 0
		if m := bracketed.FindStringSubmatchIndex(rest); m != nil && m[0] == 0 {
			s, digits := shapedAt(rest, m)
			start := noteStart{begin, begin + m[1], digits}
			switch {
			case shape == 0 || s.shape == shape && s.number > last:
				shape, last, inside = s.shape, s.number, m[1]
				r.starts = append(r.starts, start)
				sure = append(sure, s)
			case s.shape == shape:
				r.place(UnclearPlace{In: "notes", Why: "note_twice", Choices: []string{KindNote, KindText}, from: start.at, to: start.text, number: digits})
				maybe = append(maybe, s)
			}
		} else if m := bareStart.FindStringSubmatchIndex(rest); m != nil && shape == 0 {
			digits := rest[max(m[2], m[4]):max(m[3], m[5])]
			r.place(UnclearPlace{In: "notes", Why: "note_bare_number", Choices: []string{KindNote, KindText}, from: begin, to: begin + m[1], number: digits})
			maybe = append(maybe, shaped{number(digits), square}, shaped{number(digits), round})
		} else if !begun && visible(line) {
			r.place(UnclearPlace{In: "notes", Why: "notes_without_number", Choices: []string{ChoiceKeep}, from: begin, to: begin})
		}
		begun = begun || visible(line)
		// The next number in the middle of a line may be the next note, or speak of it.
		for _, m := range bracketed.FindAllStringSubmatchIndex(rest[inside:], -1) {
			s, digits := shapedAt(rest[inside:], m)
			if shape == 0 || s.shape != shape || s.number != last+1 || m[0] == 0 && inside == 0 {
				continue
			}
			from := begin + inside + m[0]
			r.place(UnclearPlace{In: "notes", Why: "note_inside_line", Choices: []string{KindNote, KindText}, from: from, to: from + m[1] - m[0], number: digits})
			maybe = append(maybe, s)
			last = s.number
		}
		at += len(line) + 1
	}
	return sure, maybe
}

func shapedAt(in string, m []int) (shaped, string) {
	if m[2] >= 0 {
		return shaped{number(in[m[2]:m[3]]), square}, in[m[2]:m[3]]
	}
	return shaped{number(in[m[4]:m[5]]), round}, in[m[4]:m[5]]
}

// result makes the pieces and the notes from what is certain and one choice for each place.
func (r *reading) result(choices []string, roundIsAdded bool) ([]TextRun, []TextNote) {
	spans := slices.Clone(r.spans)
	if roundIsAdded {
		spans = append(spans, r.rounds...)
	}
	starts := slices.Clone(r.starts)
	for i, p := range r.places {
		switch choice := choices[i]; {
		case p.In == "notes" && choice == KindNote:
			starts = append(starts, noteStart{p.from, p.to, p.number})
		case p.In == "notes" || choice == KindText:
		case p.Why == "open_bracket":
			spans = append(spans, span{p.from, p.until, KindAdded})
		case p.Why == "closing_bracket":
			spans = append(spans, span{p.until, p.to, KindAdded})
		default:
			spans = append(spans, span{p.from, p.to, choice})
		}
	}
	return cut(r.raw, spans), notesOf(r.notesRaw, starts)
}

// cut makes the pieces. A sign of a note inside added words cuts them in two. Of brackets
// inside brackets the outer ones count.
func cut(raw string, spans []span) []TextRun {
	kinds, owner := make([]string, len(raw)), make([]int, len(raw))
	paint := func(want func(string) bool) {
		for n, s := range spans {
			if !want(s.kind) {
				continue
			}
			for i := s.from; i < s.to; i++ {
				if kinds[i] == KindAdded && s.kind == KindAdded {
					continue
				}
				kinds[i], owner[i] = s.kind, n+1
			}
		}
	}
	// The outermost first, so that the inner ones find their place taken.
	slices.SortStableFunc(spans, func(a, b span) int {
		if a.from != b.from {
			return a.from - b.from
		}
		return b.to - a.to
	})
	paint(func(k string) bool { return k == KindAdded })
	paint(func(k string) bool { return k != KindAdded })
	var runs []TextRun
	for from := 0; from < len(raw); {
		to := from + 1
		for to < len(raw) && kinds[to] == kinds[from] && owner[to] == owner[from] {
			to++
		}
		kind := kinds[from]
		if kind == "" {
			kind = KindText
		}
		runs = append(runs, TextRun{kind, raw[from:to]})
		from = to
	}
	return runs
}

func notesOf(raw string, starts []noteStart) []TextNote {
	notes := []TextNote{}
	if !visible(raw) {
		return notes
	}
	slices.SortFunc(starts, func(a, b noteStart) int { return a.at - b.at })
	if len(starts) == 0 || visible(raw[:starts[0].at]) {
		starts = slices.Insert(starts, 0, noteStart{})
	}
	for i, s := range starts {
		end := len(raw)
		if i+1 < len(starts) {
			end = starts[i+1].at
		}
		notes = append(notes, TextNote{s.marker, strings.TrimFunc(raw[s.text:end], unicode.IsSpace)})
	}
	return notes
}
