package texts

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// FindingAnswer is what a person says to a finding.
type FindingAnswer struct {
	Answer   string          `json:"answer" enum:"accept,added,text,joined,separate,read"`
	Choices  []string        `json:"choices,omitempty" doc:"read: one for each place, in their order. With runs only for the places in the notes."`
	Runs     []TextRun       `json:"runs,omitempty" doc:"read: the pieces of the text, when no choice says it right. In a row they have to be the text as received, to the last byte."`
	Passages []JoinedPassage `json:"passages,omitempty" doc:"joined: which Ayahs belong together. What is not named stands by itself."`
}

// JoinedPassage is a run of Ayahs that the translator joined.
type JoinedPassage struct {
	From   int16 `json:"ayah_from"`
	To     int16 `json:"ayah_to"`
	TextOf int16 `json:"text_of,omitempty" doc:"The Ayah whose text is taken, where the texts are not the same to the last byte."`
}

// Answered is a finding with its answer.
type Answered struct {
	Finding
	Answer FindingAnswer
}

// ErrAnswer is an answer that does not fit its finding. Its text is for whoever answered.
type ErrAnswer struct{ Says string }

func (e *ErrAnswer) Error() string { return e.Says }

func wrong(format string, args ...any) error { return &ErrAnswer{fmt.Sprintf(format, args...)} }

// ErrOtherRules means that this program reads a file in another way than the one that wrote
// the findings. The file then has to be read again.
var ErrOtherRules = errors.New("texts: the file is read in another way than when its findings were written")

// Check refuses an answer that would not work.
func Check(f Finding, a FindingAnswer) error {
	if !slices.Contains(f.Details.Answers, a.Answer) {
		return wrong("this can be answered with %q", f.Details.Answers)
	}
	if a.Answer != AnswerRead && (len(a.Choices) > 0 || len(a.Runs) > 0) || a.Answer != AnswerJoined && len(a.Passages) > 0 {
		return wrong("%q goes without these details", a.Answer)
	}
	switch a.Answer {
	case AnswerRead:
		t := f.Details.Texts[0]
		row := Row{Key: Key{t.Surah, t.Ayah}, To: t.To, Text: t.Raw, Notes: t.Notes}
		_, err := segmentOf(row, row.Ayah, row.To, &Answered{f, a}, false)
		if no := new(ErrAnswer); err != nil && !errors.Is(err, ErrOtherRules) && !errors.As(err, &no) {
			return wrong("%v", err)
		}
		return err
	case AnswerJoined:
		return checkPassages(f, a.Passages)
	}
	return nil
}

func checkPassages(f Finding, passages []JoinedPassage) error {
	if len(passages) == 0 {
		return wrong("say which Ayahs belong together")
	}
	covered := map[int16]bool{}
	for _, p := range passages {
		from := slices.IndexFunc(f.Details.Texts, func(t ReceivedText) bool { return t.Ayah == p.From })
		to := slices.IndexFunc(f.Details.Texts, func(t ReceivedText) bool { return t.To == p.To })
		if from < 0 || to <= from {
			return wrong("%d to %d is no passage of several texts out of %d to %d", p.From, p.To, f.From, f.To)
		}
		of := slices.IndexFunc(f.Details.Texts, func(t ReceivedText) bool { return t.Ayah == p.TextOf })
		same := true
		for _, t := range f.Details.Texts[from : to+1] {
			if covered[t.Ayah] {
				return wrong("%d is in two passages", t.Ayah)
			}
			covered[t.Ayah] = true
			first := f.Details.Texts[from]
			same = same && t.Raw == first.Raw && t.Notes == first.Notes
		}
		switch {
		case p.TextOf == 0 && !same:
			return wrong("the texts of %d to %d are not the same: say which one is taken", p.From, p.To)
		case p.TextOf != 0 && (of < from || of > to):
			return wrong("the text of %d is not in %d to %d", p.TextOf, p.From, p.To)
		case same && f.Details.Texts[from].Raw == joinedSign, of >= 0 && isJoinedSign(Row{Text: f.Details.Texts[of].Raw}):
			return wrong("%d has no text, only a sign", p.From)
		}
	}
	for _, t := range f.Details.Texts {
		if isJoinedSign(Row{Text: t.Raw}) && !covered[t.Ayah] {
			return wrong("%d has no text, only a sign, and has to be in a passage", t.Ayah)
		}
	}
	return nil
}

// segmentOf reads one row with the answer to what is unclear about it.
func segmentOf(r Row, from, to int16, a *Answered, roundIsAdded bool) (Segment, error) {
	rd := read(r.Key, r.To, r.Text, r.Notes)
	var places []UnclearPlace
	var answer FindingAnswer
	if a != nil {
		places, answer = a.Details.Places, a.Answer
	}
	if !slices.EqualFunc(rd.places, places, func(a, b UnclearPlace) bool {
		return a.In == b.In && a.At == b.At && a.Sign == b.Sign && a.Why == b.Why && slices.Equal(a.Choices, b.Choices)
	}) {
		return Segment{}, ErrOtherRules
	}
	choices, want := answer.Choices, len(places)
	if len(answer.Runs) > 0 {
		want = 0
		for _, p := range places {
			if p.In == "notes" {
				want++
			}
		}
	}
	if len(choices) != want {
		return Segment{}, wrong("%s needs %d choices and has %d", r.Key, want, len(choices))
	}
	for i, c := range choices {
		if !slices.Contains(places[i].Choices, c) {
			return Segment{}, wrong("%s: place %d can be %q", r.Key, i+1, places[i].Choices)
		}
	}
	if len(answer.Runs) > 0 { // the places in the text are answered by the pieces
		choices = append(slices.Clone(choices), slices.Repeat([]string{KindText}, len(places)-want)...)
	}
	runs, notes := rd.result(choices, roundIsAdded)
	if len(answer.Runs) > 0 {
		if err := fitRuns(answer.Runs, notes); err != nil {
			return Segment{}, err
		}
		runs = answer.Runs
	}
	return NewSegment(Key{r.Surah, from}, to, r.Text, r.Notes, runs, notes)
}

// fitRuns refuses pieces that would take words from the narrator: a note is only the sign of
// a note of this Ayah, a label only a printed number at the beginning or the end, and added
// words stand in brackets.
func fitRuns(runs []TextRun, notes []TextNote) error {
	first, last := 0, len(runs)-1
	for first < last && !strings.ContainsFunc(runs[first].Text, isWord) {
		first++
	}
	for last > first && !strings.ContainsFunc(runs[last].Text, isWord) {
		last--
	}
	for i, r := range runs {
		switch r.Kind {
		case KindNote:
			if strings.ContainsFunc(r.Text, unicode.IsLetter) || !leadsTo(r.Text, notes) {
				return wrong("piece %d is called the sign of a note, and no note of this Ayah has it", i+1)
			}
		case KindLabel:
			if strings.ContainsFunc(r.Text, unicode.IsLetter) || !digits.MatchString(r.Text) || i != first && i != last {
				return wrong("piece %d is called a printed number, and is none at the beginning or the end", i+1)
			}
		}
	}
	for i := 0; i < len(runs); i++ {
		if runs[i].Kind != KindAdded {
			continue
		}
		begin := i // a sign of a note inside added words cuts them
		for i+1 < len(runs) && (runs[i+1].Kind == KindAdded || runs[i+1].Kind == KindNote && i+2 < len(runs) && runs[i+2].Kind == KindAdded) {
			i++
		}
		from, _ := utf8.DecodeRuneInString(runs[begin].Text)
		to, _ := utf8.DecodeLastRuneInString(runs[i].Text)
		if (bracketOf(from) == 0 || !opens(from)) && (bracketOf(to) == 0 || opens(to)) {
			return wrong("piece %d is called added words, and no bracket says so", begin+1)
		}
	}
	return nil
}

func leadsTo(sign string, notes []TextNote) bool {
	numbers := digits.FindAllString(sign, -1)
	for _, d := range numbers {
		if !slices.ContainsFunc(notes, func(n TextNote) bool {
			return slices.ContainsFunc(digits.FindAllString(n.Marker, -1), func(m string) bool { return number(m) == number(d) }) || number(n.Marker) == number(d)
		}) {
			return false
		}
	}
	if len(numbers) > 0 {
		return true
	}
	sign = strings.TrimFunc(sign, func(c rune) bool { return !unicode.IsNumber(c) && !strings.ContainsRune(signs, c) })
	return sign != "" && slices.ContainsFunc(notes, func(n TextNote) bool {
		return n.Marker == "" || n.Marker == sign || number(n.Marker) == number(sign) && number(sign) >= 0
	})
}

// Build makes the segments of matched rows, once everything is answered. The texts of the
// rows go into them as they are, and a joined text goes in once.
func Build(rows []Row, answers []Answered, q *Quran) ([]Segment, error) {
	readings := map[Key]*Answered{}
	joined := map[Key]*Answered{}
	round := ""
	for i := range answers {
		a := &answers[i]
		if err := Check(a.Finding, a.Answer); err != nil {
			return nil, err
		}
		switch a.Kind {
		case FindReading:
			readings[Key{a.Surah, a.From}] = a
		case FindJoined:
			joined[Key{a.Surah, a.From}] = a
		case FindRound:
			round = a.Answer.Answer
		}
	}
	passages := map[Key]JoinedPassage{}
	if err := passagesOf(rows, joined, passages); err != nil {
		return nil, err
	}
	out := make([]Segment, 0, len(rows))
	for i := 0; i < len(rows); i++ {
		r, from, to := rows[i], rows[i].Ayah, rows[i].To
		if p, is := passages[r.Key]; is {
			to = p.To
			for ; rows[i].To != p.To; i++ {
				if rows[i].Ayah == p.TextOf {
					r = rows[i]
				}
			}
			if rows[i].Ayah == p.TextOf {
				r = rows[i]
			}
		}
		if rd := read(r.Key, r.To, r.Text, r.Notes); len(rd.rounds) > 0 && round == "" {
			return nil, ErrOtherRules
		}
		s, err := segmentOf(r, from, to, readings[r.Key], round == AnswerAdded)
		if err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, Complete(out, q)
}

func passagesOf(rows []Row, joined map[Key]*Answered, into map[Key]JoinedPassage) error {
	words := make([]string, len(rows))
	for i, r := range rows {
		words[i] = folded(r.Text)
	}
	found := findJoined(rows, words)
	if len(found) != len(joined) {
		return ErrOtherRules
	}
	for _, f := range found {
		a := joined[Key{f.Surah, f.From}]
		if a == nil || a.To != f.To || !slices.Equal(a.Details.Texts, f.Details.Texts) {
			return ErrOtherRules
		}
		for _, p := range a.Answer.Passages {
			into[Key{f.Surah, p.From}] = p
		}
	}
	return nil
}

// Complete is an error unless every Ayah is in exactly one segment (TRA-6).
func Complete(segments []Segment, q *Quran) error {
	next := 0
	for _, s := range segments {
		for a := s.From; a <= s.To; a++ {
			if next >= len(q.keys) || q.keys[next] != (Key{s.Surah, a}) {
				return fmt.Errorf("texts: %d:%d is not the Ayah that comes next", s.Surah, a)
			}
			next++
		}
	}
	if next != len(q.keys) {
		return fmt.Errorf("texts: %s is missing", q.keys[next])
	}
	return nil
}
