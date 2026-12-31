package texts

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The shapes of brackets. The wide ones are those of Chinese. What the others mean differs so
// much that they are asked about wherever they stand.
const (
	square = '['
	round  = '('
	other  = '{'
)

const (
	openers = "\\[［(（{｛〔【〖⟦⦗\uFD3F"
	closers = "\\]］)）}｝〕】〗⟧⦘\uFD3E"
)

// bracketOf is the shape of a bracket, or 0 for every other character. What is spoken depends
// on it: see rulebook before changing it.
func bracketOf(r rune) rune {
	switch {
	case strings.ContainsRune("[]［］", r):
		return square
	case strings.ContainsRune("()（）", r):
		return round
	case strings.ContainsRune("{}｛｝〔〕【】〖〗⟦⟧⦗⦘\uFD3E\uFD3F", r):
		return other
	}
	return 0
}

func opens(r rune) bool { return strings.ContainsRune("[［(（{｛〔【〖⟦⦗\uFD3F", r) }

// UnclearPlace is something in a text or its notes that can be read in more than one way. Whoever
// answers takes one of the choices.
type UnclearPlace struct {
	In      string   `json:"in" enum:"text,notes"`
	At      int      `json:"at" doc:"How many characters (Unicode code points) stand before it."`
	Sign    string   `json:"sign" doc:"What stands there."`
	Why     string   `json:"why" enum:"number_without_note,number_twice,number_at_word,bare_number,sign,no_words,other_brackets,open_bracket,closing_bracket,printed_number,other_number,note_twice,note_start,note_inside_line,note_bare_number,note_without_sign,note_empty,notes_without_number"`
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

	covered []bool       // the bytes of the text that a sign or a question about one takes
	seen    map[int]bool // the numbers in those questions
}

// OtherNumber is the reason that is never answered for several Ayahs at once: a number that is
// printed where that of the Ayah stands and is another one is the best sign there is of a row
// that belongs elsewhere.
const OtherNumber = "other_number"

// noteStart is where a note begins in the block of notes.
type noteStart struct {
	at, text int
	marker   string
}

// A number in brackets: "[2]", "( 12 )". \p{Nd} are the digits of all scripts.
var (
	bracketed = regexp.MustCompile(`[\[［]\s*(\p{Nd}{1,3})\s*[\]］]|[(（]\s*(\p{Nd}{1,3})\s*[)）]`)
	// Brackets of any kind, also two that do not belong together, with no letter between them:
	// "[1,2]", "[1.]", "(۱)", "{*}", "<3>". With a number or a sign they may lead to a note.
	wordless = regexp.MustCompile(`[<` + openers + `]([^\p{L}<>` + openers + closers + `]*)[>` + closers + `]`)
	signed   = regexp.MustCompile(`[\p{N}` + signs + `]`)
	halfSign = regexp.MustCompile(`^\s*(\p{Nd}+)`)
	digits   = regexp.MustCompile(`\p{Nd}+`)
	// Raised numbers, numbers in circles, stars and the like.
	raised = regexp.MustCompile(`\p{No}+|[` + signs + `]+`)
	// A number right behind a word, as when the brackets or the raised form of a sign were lost.
	atWord = regexp.MustCompile(`\p{L}[\p{M}\p{P}\p{Cf}]*?(\p{Nd}+)`)
	// At the beginning of a line of notes: "1.", "1)", "1 -", or a raised number.
	bareStart = regexp.MustCompile(`^(?:(\p{Nd}{1,3})\s*[.)\-:–]|(\p{No}+|[` + signs + `]+))`)
	// At the beginning of a text: the number of its Ayah, or from one to another.
	printed = regexp.MustCompile(`^\s*[(（]?(\p{Nd}{1,3})(?:\s*[-–—]\s*(\p{Nd}{1,3}))?\s*[)）]?(?:[.:)\-–](?:\s|$))?`)
	// Any number at the beginning, also with that of the Surah: "254.", "(2:254)", "254-256".
	leading = regexp.MustCompile(`^([\s\p{Z}\p{Cf}]*)([` + openers + `]?)\s*(?:(\p{Nd}{1,3})\s*[:：]\s*)?(\p{Nd}+)(?:\s*[-–—]\s*(\p{Nd}+))?\s*([` + closers + `]?)`)
	// And any at the end.
	trailing = regexp.MustCompile(`(\p{Nd}+)[\p{P}\p{Z}\p{Cf}\s]*$`)
)

const signs = "*†‡§¶※#^‖٭"

// number is the value of digits in any script, or -1.
func number(s string) int {
	n := 0
	for _, r := range s {
		d := digit(r)
		if d < 0 {
			return -1
		}
		n = min(n*10+d, 1_000_000) // no number that means anything here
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
// Only what is written the one way in which signs of notes are written is certain: a number in
// a pair of brackets that has a note, once. Whatever else looks like a sign of a note or a
// printed number is a question.
func read(k Key, to int16, raw, notesRaw string) reading {
	r := reading{raw: raw, notesRaw: notesRaw, covered: make([]bool, len(raw)), seen: map[int]bool{}}
	notes, maybe := r.readNotes()
	all := slices.Concat(notes, maybe)
	label, times := 0, map[shaped]int{}
	if r.has(isSign) {
		label = r.readLabel(k, to, all)
		times = r.readNumbers(k, to, notes, all)
		r.readWordless(k, to, all)
	}
	r.readSigns(k, to, all)
	r.readBrackets(label)

	for i, s := range notes {
		start, end := r.starts[i], len(notesRaw)
		if i+1 < len(notes) {
			end = r.starts[i+1].at
		}
		if times[s] == 0 && !r.seen[s.number] {
			r.place(UnclearPlace{In: "notes", Why: "note_without_sign", Choices: []string{ChoiceKeep}, from: start.at, to: start.text})
		}
		if !strings.ContainsFunc(notesRaw[start.text:end], isWord) {
			r.place(UnclearPlace{In: "notes", Why: "note_empty", Choices: []string{ChoiceKeep}, from: start.at, to: start.text})
		}
	}
	r.finish()
	return r
}

func isSign(c rune) bool { return unicode.IsNumber(c) || strings.ContainsRune(signs, c) }

func isWord(c rune) bool { return unicode.IsLetter(c) || unicode.IsNumber(c) }

// has says whether such a character stands anywhere that is not asked about yet.
func (r *reading) has(is func(rune) bool) bool {
	for i, c := range r.raw {
		if !r.covered[i] && is(c) {
			return true
		}
	}
	return false
}

func (r *reading) cover(from, to int) {
	for i := from; i < to; i++ {
		r.covered[i] = true
	}
}

// question asks what a sign in the text is, and remembers the numbers in it.
func (r *reading) question(why string, from, to int, marker string, choices ...string) {
	r.place(UnclearPlace{In: "text", Why: why, Choices: choices, from: from, to: to, number: marker})
	r.cover(from, to)
	for _, d := range digits.FindAllString(r.raw[from:to], -1) {
		r.seen[number(d)] = true
	}
	r.seen[number(r.raw[from:to])] = true // a raised one
}

// readNumbers reads the numbers in brackets. One is the sign of a note if there is a note of
// that number (contracts, 4), in the same brackets, and it stands there once.
func (r *reading) readNumbers(k Key, to int16, notes, all []shaped) map[shaped]int {
	found := bracketed.FindAllStringSubmatchIndex(r.raw, -1)
	times := map[shaped]int{}
	for _, m := range found {
		s, _ := shapedAt(r.raw, m)
		times[s]++
	}
	for _, m := range found {
		if r.covered[m[0]] {
			continue
		}
		s, digits := shapedAt(r.raw, m)
		choices := []string{KindNote, KindAdded}
		if s.shape == round {
			choices = append(choices, KindText)
		}
		switch has := slices.Contains(notes, s); {
		case has && times[s] == 1:
			r.spans = append(r.spans, span{m[0], m[1], KindNote})
			r.cover(m[0], m[1])
		case has:
			r.question("number_twice", m[0], m[1], digits, choices...)
		case s.shape == round && !hasNumber(all, s.number) && r.isLast(m[1]):
			r.question(ofAyah(k, to, s.number), m[0], m[1], digits, KindLabel, KindNote, KindAdded, KindText)
		default:
			r.question("number_without_note", m[0], m[1], digits, choices...)
		}
	}
	return times
}

func hasNumber(notes []shaped, n int) bool {
	return slices.ContainsFunc(notes, func(s shaped) bool { return s.number == n })
}

// isLast says whether nothing to read follows.
func (r *reading) isLast(at int) bool { return !strings.ContainsFunc(r.raw[at:], isWord) }

// ofAyah is why a printed number is a question.
func ofAyah(k Key, to int16, n int) string {
	if int(k.Ayah) <= n && n <= int(max(to, k.Ayah)) {
		return "printed_number"
	}
	return OtherNumber
}

// readWordless reads the brackets that hold a number or a sign in any other way, and no word.
func (r *reading) readWordless(k Key, to int16, all []shaped) {
	for _, m := range wordless.FindAllStringSubmatchIndex(r.raw, -1) {
		inside := r.raw[m[2]:m[3]]
		if slices.Contains(r.covered[m[0]:m[1]], true) || !signed.MatchString(inside) ||
			r.raw[m[0]] == '<' && strings.ContainsFunc(inside, unicode.IsSpace) { // "1 < 2 and 3 > 2"
			continue
		}
		first, _ := utf8.DecodeRuneInString(r.raw[m[0]:])
		why, n := "no_words", digits.FindAllString(inside, -1)
		if len(n) == 1 && bracketOf(first) != square && !hasNumber(all, number(n[0])) && r.isLast(m[1]) {
			why = ofAyah(k, to, number(n[0]))
		}
		choices := []string{KindNote, KindAdded, KindText}
		if len(n) > 0 && r.isLast(m[1]) {
			choices = append(choices, KindLabel)
		}
		r.question(why, m[0], m[1], bare(inside), choices...)
	}
}

// bare is a marker without the blanks around it.
func bare(s string) string {
	return strings.TrimFunc(s, func(c rune) bool { return unicode.IsSpace(c) || unicode.Is(unicode.Cf, c) })
}

// readSigns reads what stands there without brackets.
func (r *reading) readSigns(k Key, to int16, all []shaped) {
	if !r.has(isSign) {
		return // as almost always, and the expressions below are slow
	}
	for _, m := range raised.FindAllStringIndex(r.raw, -1) {
		if slices.Contains(r.covered[m[0]:m[1]], true) {
			continue
		}
		why := "sign"
		if number(r.raw[m[0]:m[1]]) >= 0 {
			why = "bare_number"
		}
		r.question(why, m[0], m[1], r.raw[m[0]:m[1]], KindNote, KindText)
	}
	if m := trailing.FindStringSubmatchIndex(r.raw); m != nil && !r.covered[m[2]] {
		n := number(r.raw[m[2]:m[3]])
		if w := atWord.FindAllStringSubmatchIndex(r.raw, -1); len(w) == 0 || w[len(w)-1][2] != m[2] || !hasNumber(all, n) {
			r.question(ofAyah(k, to, n), m[2], m[3], r.raw[m[2]:m[3]], KindLabel, KindNote, KindText)
		}
	}
	for _, m := range atWord.FindAllStringSubmatchIndex(r.raw, -1) {
		if !r.covered[m[2]] {
			r.question("number_at_word", m[2], m[3], r.raw[m[2]:m[3]], KindNote, KindText)
		}
	}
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
		p.At, p.Sign = utf8.RuneCountInString(in[:p.from]), shortened(in[p.from:p.to])
	}
}

// readBrackets finds the words in brackets. Those in square ones are the translator's own.
// What round ones mean differs from one publisher to another, and is asked once for a file.
func (r *reading) readBrackets(from int) {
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
		if shape == 0 || r.covered[i] {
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
		switch {
		case !strings.ContainsFunc(r.raw[s.from:s.to], unicode.IsLetter):
			r.place(UnclearPlace{In: "text", Why: "no_words", Choices: []string{KindNote, KindAdded, KindText}, from: s.from, to: s.to})
		case shape == square:
			r.spans = append(r.spans, s)
		case shape == round:
			r.rounds = append(r.rounds, s)
		default:
			r.place(UnclearPlace{In: "text", Why: "other_brackets", Choices: []string{KindAdded, KindText}, from: s.from, to: s.to})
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
			// "[1" is asked about already: its note is not one that nothing leads to.
			if m := halfSign.FindStringSubmatch(r.raw[s.at+s.len:]); m != nil {
				r.seen[number(m[1])] = true
			}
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

// readLabel looks for a number in front of the text. It could also belong to the text, so it
// is a question, and one of its own when it is not the number of this Ayah.
func (r *reading) readLabel(k Key, to int16, notes []shaped) (end int) {
	m := leading.FindStringSubmatchIndex(r.raw)
	if m == nil {
		return 0
	}
	part := func(n int) string {
		if m[2*n] < 0 {
			return ""
		}
		return r.raw[m[2*n]:m[2*n+1]]
	}
	from := number(part(4))
	last, surah := from, int(k.Surah)
	if part(5) != "" {
		last = number(part(5))
	}
	if part(3) != "" {
		surah = number(part(3))
	}
	isOurs := surah == int(k.Surah) && (from == int(k.Ayah) || from < int(k.Ayah) && int(k.Ayah) <= last)
	isNote := hasNumber(notes, from)
	if open, _ := utf8.DecodeRuneInString(part(2)); isNote && part(2) != "" && part(6) != "" && (!isOurs || bracketOf(open) == square) {
		return 0 // the sign of a note, or what looks like one
	}
	begin := m[4]
	end = begin + len(strings.TrimRightFunc(r.raw[begin:m[1]], unicode.IsSpace))
	if c, n := utf8.DecodeRuneInString(r.raw[end:]); strings.ContainsRune(".:)-–،。、", c) {
		if next, _ := utf8.DecodeRuneInString(r.raw[end+n:]); !unicode.IsDigit(next) {
			end += n
		}
	}
	why, choices := OtherNumber, []string{KindLabel, KindText}
	if isOurs {
		why = "printed_number"
	}
	if isNote {
		choices = append(choices, KindNote)
	}
	r.question(why, begin, end, part(4), choices...)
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
			default: // other brackets than the notes before it
				r.place(UnclearPlace{In: "notes", Why: "note_start", Choices: []string{KindNote, KindText}, from: start.at, to: start.text, number: digits})
				maybe = append(maybe, s)
			}
		} else if m := wordless.FindStringSubmatchIndex(rest); m != nil && m[0] == 0 && signed.MatchString(rest[m[2]:m[3]]) {
			r.place(UnclearPlace{In: "notes", Why: "note_start", Choices: []string{KindNote, KindText}, from: begin, to: begin + m[1], number: bare(rest[m[2]:m[3]])})
			for _, d := range digits.FindAllString(rest[m[2]:m[3]], -1) {
				maybe = append(maybe, shaped{number(d), square}, shaped{number(d), round})
			}
		} else if m := bareStart.FindStringSubmatchIndex(rest); m != nil {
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
