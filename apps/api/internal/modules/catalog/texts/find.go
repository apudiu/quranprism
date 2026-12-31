package texts

import (
	"cmp"
	"fmt"
	"math"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The kinds of findings. Each is answered by a person before the text can be published.
const (
	FindIdentity   = "identity"       // is this the text that the Edition stands for?
	FindVersion    = "version"        // another text with the same version number
	FindLanguage   = "language"       // it does not look like the language of the Edition
	FindRound      = "round_brackets" // what words in round brackets are, for the whole file
	FindJoined     = "joined"         // Ayahs that seem to be one passage (TRA-4)
	FindReading    = "reading"        // signs that can be read in more than one way
	FindMarkup     = "markup"         // HTML or the like, which listeners would see as it is
	FindCharacters = "characters"     // characters that do not belong into a text
	FindCopy       = "copy"           // the words of another Ayah
	FindShifted    = "shifted"        // the texts of a stretch seem to be one Ayah off
	FindScript     = "script"         // an Ayah in other letters than the rest, or without any
	FindLength     = "length"         // far shorter or longer than the Arabic lets expect
)

// The answers.
const (
	AnswerAccept   = "accept" // somebody has looked, and it is right as it is
	AnswerAdded    = KindAdded
	AnswerText     = KindText
	AnswerJoined   = "joined"
	AnswerSeparate = "separate"
	AnswerRead     = "read" // with a choice for each place, or the pieces themselves
)

// Finding is one thing that a person has to answer. Surah is 0 when it is about the file.
type Finding struct {
	Kind string
	// Pattern is the same for findings that are alike, so that one answer can cover them.
	Pattern         string
	Surah, From, To int16
	Details         FindingDetails
}

// FindingDetails say what there is to see. Which of them are there depends on the kind.
type FindingDetails struct {
	Answers  []string       `json:"answers" doc:"What can be answered. None of them is suggested."`
	Texts    []ReceivedText `json:"texts,omitempty" doc:"The Ayahs that this is about, as received."`
	Why      []string       `json:"why,omitempty" doc:"joined: same_words, contained, printed_range, sign, sign_with_notes (the notes beside the sign are in no passage). language: script, words, named. script: no_letter, other_script."`
	Places   []UnclearPlace `json:"places,omitempty" doc:"reading: what can be read in more than one way."`
	Signs    []string       `json:"signs,omitempty" doc:"markup, characters: what was found."`
	Count    int            `json:"count,omitempty" doc:"How many Ayahs this covers."`
	About    *AboutFile     `json:"about,omitempty" doc:"identity, version, language: what the file says of itself."`
	Expected string         `json:"expected,omitempty" doc:"language: that of the Edition."`
	Offset   int            `json:"offset,omitempty" doc:"shifted: how many Ayahs the text seems to be ahead of its place."`
	Earlier  string         `json:"earlier,omitempty" doc:"round_brackets: what was answered for the version before."`
	Others   []string       `json:"others,omitempty" doc:"identity, version: what else has this name or number."`
	Alone    bool           `json:"alone,omitempty" doc:"reading: this one is never answered together with others."`
	Same     bool           `json:"same,omitempty" doc:"joined: the texts are the same to the last byte."`
}

// ReceivedText is an Ayah as received.
type ReceivedText struct {
	Surah int16  `json:"surah"`
	Ayah  int16  `json:"ayah"`
	To    int16  `json:"ayah_to"`
	Raw   string `json:"raw"`
	Notes string `json:"notes_raw"`
}

func textOf(r Row) ReceivedText { return ReceivedText{r.Surah, r.Ayah, r.To, r.Text, r.Notes} }

// Sample are a few Ayahs that people know, for the question whether this is the right text.
func Sample(rows []Row) (out []ReceivedText) {
	known := []Key{{1, 1}, {1, 5}, {2, 255}, {36, 1}, {112, 1}, {114, 1}}
	for _, r := range rows {
		if slices.Contains(known, r.Key) {
			out = append(out, textOf(r))
		}
	}
	return out
}

// sampleCount is how many Ayahs stand for a question about the whole file.
const sampleCount = 10

// joinedSign stands for "is part of the Ayah before" in the files of some publishers.
const joinedSign = "*"

func isJoinedSign(r Row) bool { return strings.TrimSpace(r.Text) == joinedSign }

// maxPlaces is more than a text of a person can have. Beyond it nobody could answer.
const maxPlaces = 200

// Readable refuses what no answer could make a text of: an Ayah that holds nothing but signs
// of notes.
func Readable(rows []Row) error {
	var bad Refusal
	for _, r := range rows {
		if isJoinedSign(r) {
			continue
		}
		rd := read(r.Key, r.To, r.Text, r.Notes)
		if len(rd.places) > maxPlaces {
			bad.add(FileProblem{"too_unclear", r.Line, r.String(), fmt.Sprintf("%s has %d unclear places", r.Key, len(rd.places))})
			continue
		}
		if len(rd.places) > 0 {
			continue // an answer that leaves nothing is refused
		}
		if runs, _ := rd.result(nil, true); !visible(Spoken(runs, true)) {
			bad.add(FileProblem{"nothing_to_read", r.Line, r.String(), fmt.Sprintf("%s holds nothing but signs of notes", r.Key)})
		}
	}
	return bad.orNil()
}

// Find says all that has to be answered about matched rows. What the texts themselves
// cannot tell (identity, version) is added by whoever knows the other versions.
func Find(rows []Row, about AboutFile, language Language, earlierRound string, q *Quran) []Finding {
	var out []Finding
	if f := findLanguage(rows, about, language); f != nil {
		out = append(out, *f)
	}
	words := make([]string, len(rows))
	var rounds []ReceivedText
	count := 0
	var each []Finding
	for i, r := range rows {
		words[i] = folded(r.Text)
		if isJoinedSign(r) {
			continue
		}
		rd := read(r.Key, r.To, r.Text, r.Notes)
		if len(rd.rounds) > 0 {
			if count++; len(rounds) < sampleCount {
				rounds = append(rounds, textOf(r))
			}
		}
		if len(rd.places) > 0 {
			alone := slices.ContainsFunc(rd.places, func(p UnclearPlace) bool { return p.Why == OtherNumber })
			each = append(each, about1(FindReading, patternOf(rd.places), r, FindingDetails{Answers: []string{AnswerRead}, Places: rd.places, Alone: alone}))
		}
		if signs := markupIn(r.Text, r.Notes); len(signs) > 0 {
			each = append(each, about1(FindMarkup, strings.Join(signs, " "), r, FindingDetails{Answers: []string{AnswerAccept}, Signs: signs}))
		}
		if signs := oddIn(r.Text, r.Notes); len(signs) > 0 {
			each = append(each, about1(FindCharacters, strings.Join(signs, " "), r, FindingDetails{Answers: []string{AnswerAccept}, Signs: signs}))
		}
	}
	if count > 0 {
		out = append(out, Finding{Kind: FindRound, Details: FindingDetails{
			Answers: []string{AnswerAdded, AnswerText}, Texts: rounds, Count: count, Earlier: earlierRound,
		}})
	}
	out = append(out, findJoined(rows, words)...)
	out = append(out, findCopies(rows, words, q)...)
	out = append(out, findLengths(rows, q)...)
	out = append(out, findScripts(rows, language)...)
	out = append(out, each...)
	slices.SortStableFunc(out, func(a, b Finding) int { return cmp.Or(cmp.Compare(a.Surah, b.Surah), cmp.Compare(a.From, b.From)) })
	return out
}

func about1(kind, pattern string, r Row, d FindingDetails) Finding {
	d.Texts = []ReceivedText{textOf(r)}
	return Finding{Kind: kind, Pattern: pattern, Surah: r.Surah, From: r.Ayah, To: r.To, Details: d}
}

// patternOf names the reasons, each once.
func patternOf(places []UnclearPlace) string {
	var why []string
	for _, p := range places {
		if !slices.Contains(why, p.Why) {
			why = append(why, p.Why)
		}
	}
	slices.Sort(why)
	return strings.Join(why, " ")
}

// folded are the letters and digits of a text, in small letters, one blank between words and
// without the signs of notes and a printed number: what is left is the same where two texts
// have the same words. It only serves to compare, and is never kept.
func folded(s string) string {
	s = bracketed.ReplaceAllString(s, " ")
	if m := printed.FindStringSubmatchIndex(s); m != nil && m[4] >= 0 {
		s = s[m[1]:]
	}
	var b strings.Builder
	gap := false
	for _, r := range s {
		switch {
		case unicode.IsLetter(r), unicode.IsDigit(r), unicode.IsMark(r):
			if gap && b.Len() > 0 {
				b.WriteByte(' ')
			}
			gap = false
			b.WriteRune(unicode.ToLower(r))
		case r != '\u200C' && r != '\u200D':
			gap = true
		}
	}
	return b.String()
}

// contained is how long a text has to be before finding all of it in the next one means
// something.
const contained = 40

// findJoined groups neighbours that seem to be one passage. Some words are repeated in the
// Quran itself (94:5 and 94:6), so this is always a question.
func findJoined(rows []Row, words []string) []Finding {
	linked := make([][]string, len(rows)) // why a row belongs to the one before it
	link := func(i int, why string) {
		if i > 0 && i < len(rows) && rows[i].Surah == rows[i-1].Surah && !slices.Contains(linked[i], why) {
			linked[i] = append(linked[i], why)
		}
	}
	at := make(map[Key]int, len(rows))
	for i, r := range rows {
		for a := r.Ayah; a <= r.To; a++ {
			at[Key{r.Surah, a}] = i
		}
	}
	for i, r := range rows {
		if isJoinedSign(r) {
			if i > 0 && rows[i-1].Surah == r.Surah {
				link(i, "sign")
			} else {
				link(i+1, "sign")
			}
			if visible(r.Notes) {
				link(i, "sign_with_notes")
			}
			continue
		}
		if i > 0 && rows[i-1].Surah == r.Surah && !isJoinedSign(rows[i-1]) {
			a, b := words[i-1], words[i]
			if len(a) > len(b) {
				a, b = b, a
			}
			if a == b {
				link(i, "same_words")
			} else if utf8.RuneCountInString(a) >= contained && strings.Contains(b, a) {
				link(i, "contained")
			}
		}
		if from, to := printedRange(r.Key, r.Text); from < to {
			for a := from + 1; a <= to && a-from <= contained; a++ {
				if n, ok := at[Key{r.Surah, int16(a)}]; ok && rows[n].Ayah == int16(a) {
					link(n, "printed_range")
				}
			}
		}
	}
	var out []Finding
	for i := 0; i < len(rows); {
		end := i + 1
		var why []string
		for end < len(rows) && len(linked[end]) > 0 {
			why = append(why, linked[end]...)
			end++
		}
		if end > i+1 || isJoinedSign(rows[i]) {
			out = append(out, joinedFinding(rows[i:end], why))
		}
		i = end
	}
	return out
}

func joinedFinding(rows []Row, why []string) Finding {
	slices.Sort(why)
	d := FindingDetails{Answers: []string{AnswerJoined, AnswerSeparate}, Why: slices.Compact(why), Same: true}
	for _, r := range rows {
		d.Texts = append(d.Texts, textOf(r))
		d.Same = d.Same && r.Text == rows[0].Text && r.Notes == rows[0].Notes
		if isJoinedSign(r) {
			d.Answers = []string{AnswerJoined}
		}
	}
	return Finding{Kind: FindJoined, Pattern: strings.Join(d.Why, " "), Surah: rows[0].Surah, From: rows[0].Ayah, To: rows[len(rows)-1].To, Details: d}
}

// findCopies looks for the same words under Ayahs that are not neighbours and whose Arabic
// is not alike.
func findCopies(rows []Row, words []string, q *Quran) []Finding {
	first := map[string]int{}
	var out []Finding
	for i, r := range rows {
		if utf8.RuneCountInString(words[i]) < contained || r.Ayah != r.To {
			continue
		}
		n, twice := first[words[i]]
		if !twice {
			first[words[i]] = i
			continue
		}
		if o := rows[n]; n != i-1 && alike(q.arabic[o.Key], q.arabic[r.Key]) < 0.25 {
			f := about1(FindCopy, "", r, FindingDetails{Answers: []string{AnswerAccept}})
			f.Details.Texts = append(f.Details.Texts, textOf(o))
			out = append(out, f)
		}
	}
	return out
}

// alike is the share of words that two Arabic texts have in common, by their letters alone.
func alike(a, b string) float64 {
	one, two := arabicWords(a), arabicWords(b)
	both := 0
	for w := range one {
		if two[w] {
			both++
		}
	}
	return float64(both) / float64(max(1, len(one)+len(two)-both))
}

func arabicWords(s string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(s) {
		out[strings.Map(func(r rune) rune {
			if unicode.IsLetter(r) {
				return r
			}
			return -1
		}, w)] = true
	}
	return out
}

// How a text compares with what the length of the Arabic lets expect.
const (
	window     = 12  // Ayahs in a stretch
	lengthOff  = 6.0 // times shorter or longer
	lengthOver = 60  // letters: below, a few words more or less mean nothing
)

func letters(s string) int {
	n := 0
	for _, r := range s {
		if unicode.IsLetter(r) {
			n++
		}
	}
	return n
}

// findLengths finds texts that are far too short or too long, and stretches that fit much
// better when they are moved by one Ayah, as after a row that was lost.
func findLengths(rows []Row, q *Quran) []Finding {
	var out []Finding
	theirs, ours := make([]float64, len(rows)), make([]float64, len(rows))
	var ratios []float64
	for i, r := range rows {
		n := 0
		for a := r.Ayah; a <= r.To; a++ {
			n += letters(q.arabic[Key{r.Surah, a}])
		}
		theirs[i], ours[i] = math.Log(float64(letters(r.Text)+4)), math.Log(float64(n+4))
		ratios = append(ratios, theirs[i]-ours[i])
	}
	if len(ratios) == 0 {
		return nil
	}
	sorted := slices.Sorted(slices.Values(ratios))
	usual := sorted[len(sorted)/2]
	for i, r := range rows {
		long := letters(r.Text) >= lengthOver || math.Exp(ours[i]+usual) >= lengthOver
		if long && !isJoinedSign(r) && math.Abs(ratios[i]-usual) > math.Log(lengthOff) {
			out = append(out, about1(FindLength, "", r, FindingDetails{Answers: []string{AnswerAccept}}))
		}
	}
	return append(out, findShifts(rows, theirs, ours, usual)...)
}

func findShifts(rows []Row, theirs, ours []float64, usual float64) []Finding {
	misfit := func(from, by int) (sum float64) {
		for i := from; i < from+window; i++ {
			d := theirs[i] - ours[i+by] - usual
			sum += d * d
		}
		return sum / window
	}
	var out []Finding
	for i := 1; i+window < len(rows); i++ {
		if rows[i-1].Surah != rows[i+window].Surah {
			continue
		}
		for _, by := range []int{-1, 1} {
			if is, moved := misfit(i, 0), misfit(i, by); is < 0.15 || is < 6*moved {
				continue
			}
			last := len(out) - 1
			if last >= 0 && out[last].Surah == rows[i].Surah && out[last].To >= rows[i].Ayah-1 && out[last].Details.Offset == by {
				out[last].To = rows[i+window-1].To
			} else {
				out = append(out, Finding{Kind: FindShifted, Surah: rows[i].Surah, From: rows[i].Ayah, To: rows[i+window-1].To,
					Details: FindingDetails{Answers: []string{AnswerAccept}, Offset: by, Texts: []ReceivedText{textOf(rows[i]), textOf(rows[i+1])}}})
			}
			break
		}
	}
	return out
}

// markupIn names tags, entities and the signs of Markdown, each once.
func markupIn(texts ...string) []string {
	var out []string
	for _, s := range texts {
		for _, m := range markup.FindAllString(s, -1) {
			if !slices.Contains(out, m) && len(out) < sampleCount {
				out = append(out, m)
			}
		}
	}
	slices.Sort(out)
	return out
}

// oddIn names characters that do not belong into a text: those that are not seen but for the
// ones that some scripts need, those that stand for a broken one, and letters of another
// script inside a word.
func oddIn(texts ...string) []string {
	odd := map[rune]bool{}
	for _, s := range texts {
		word := "" // the script that the word began in
		for _, r := range s {
			script := scriptOf(r)
			switch {
			case r == '\n', r == '\u200C', r == '\u200D', r == '\u200E', r == '\u200F', r == '\u00A0', r == '\u202F', r == '\u2009', r == '\u3000':
			case unicode.IsControl(r), unicode.Is(unicode.Cf, r), unicode.Is(unicode.Co, r), r == utf8.RuneError, !unicode.IsPrint(r) && !unicode.IsSpace(r),
				unicode.Is(unicode.Zl, r), unicode.Is(unicode.Zp, r):
				odd[r] = true
			case script != "" && word != "" && script != word:
				odd[r] = true
			}
			if !unicode.IsLetter(r) && !unicode.IsMark(r) {
				word = ""
			} else if word == "" {
				word = script
			}
		}
	}
	var out []string
	for r := range odd {
		out = append(out, fmt.Sprintf("U+%04X", r))
	}
	slices.Sort(out)
	return out
}
