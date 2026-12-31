package texts

import (
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts/textstest"
	"github.com/apudiu/quranprism/api/internal/modules/content"
)

var quran = func() *Quran {
	pinned, err := content.Pinned()
	if err != nil {
		panic(err)
	}
	keys, arabic := make([]Key, len(pinned)), make([]string, len(pinned))
	for i, p := range pinned {
		keys[i], arabic[i] = Key{p.Surah, p.Number}, p.Text
	}
	return NewQuran(keys, arabic)
}()

var french = Language{Tag: "fr", English: "French"}

func short(runs []TextRun) string {
	var b strings.Builder
	for _, r := range runs {
		fmt.Fprintf(&b, "%s<%s>", map[string]string{KindText: "", KindAdded: "a", KindNote: "n", KindLabel: "l"}[r.Kind], r.Text)
	}
	return b.String()
}

const goldenOfRules1 = "c6d79c8b76393dbc078bdeee6ca7e6e9f52de3ca82e8b9755cecf6f4c2532190 ae1f01e9d1cdddd950983085f1e4666fdc7da7b3bc58c3a7ddbf0496c0b3c900 " +
	"71e97afda9ba067fd669c79188d43a12a87ae7717897aa2acd38b8dccfd41fde 16c3cd612586cad32658b940996d1fe5bdb45fdb75d8589764c9d706bab0b2a2"

// What is certain, and what is not. The words are invented, the signs are those of real files.
func TestReading(t *testing.T) {
	for _, c := range []struct {
		name, raw, notes string
		runs             string // as far as it is certain
		places           string // why:sign
		numbered         string // the markers of the notes
	}{
		{"a plain text", "Balo zumi.", "", "<Balo zumi.>", "", ""},
		{"a marker beside added words", "Balo[1] [zumi fe] tar[2].", "[1] one\n [2] two", "<Balo>n<[1]>< >a<[zumi fe]>< tar>n<[2]><.>", "", "1,2"},
		{"two markers side by side", "Balo[1][2]", "[1] one\r\n[2] two", "<Balo>n<[1]>n<[2]>", "", "1,2"},
		{"notes that begin at 2", "Balo[2] zumi[3]", "[2] two\n[3] three", "<Balo>n<[2]>< zumi>n<[3]>", "", "2,3"},
		{"a number without a note", "Balo [2] zumi[1]", "[1] one", "<Balo [2] zumi>n<[1]>", "number_without_note:[2]", "1"},
		{"a number, and no notes at all", "Balo [40] zumi", "", "<Balo [40] zumi>", "number_without_note:[40]", ""},
		{"a number twice", "Balo[1] zumi[1]", "[1] one", "<Balo[1] zumi[1]>", "number_twice:[1] number_twice:[1]", "1"},
		{"added words in added words", "Balo [zumi [fe] tar] ko", "", "<Balo >a<[zumi [fe] tar]>< ko>", "", ""},
		{"a marker in added words", "Balo [zumi[1] fe] ko", "[1] one", "<Balo >a<[zumi>n<[1]>a< fe]>< ko>", "", "1"},
		{"an open bracket", "Balo [zumi fe", "", "<Balo [zumi fe>", "open_bracket:[", ""},
		{"an open bracket before a whole one", "[balo zumi [fe] tar", "", "<[balo zumi >a<[fe]>< tar>", "open_bracket:[", ""},
		{"a closing bracket alone", "Balo zumi] fe", "", "<Balo zumi] fe>", "closing_bracket:]", ""},
		{"round brackets are no certain matter", "Balo (zumi) fe", "", "<Balo (zumi) fe>", "", ""},
		{"round markers", "Balo(1) zumi (fe)", "(1) one", "<Balo>n<(1)>< zumi (fe)>", "", "1"},
		{"a round number with square notes", "Balo (1) zumi[1]", "[1] one", "<Balo (1) zumi>n<[1]>", "number_without_note:(1)", "1"},
		{"a round number that is only one", "Balo (40) zumi", "", "<Balo (40) zumi>", "number_without_note:(40)", ""},
		{"Persian digits", "Balo[۲] zumi[۱۲]", "[۲] two\n[۱۲] twelve", "<Balo>n<[۲]>< zumi>n<[۱۲]>", "", "۲,۱۲"},
		{"Bangla digits, and others in the notes", "Balo[২]", "[2] two", "<Balo>n<[২]>", "", "2"},
		{"wide brackets", "巴洛［１］祖米［费塔］", "［１］一", "<巴洛>n<［１］><祖米>a<［费塔］>", "", "１"},
		{"marks of direction", "\u200Fبا[1]\u200F لو", "[1] one", "<\u200Fبا>n<[1]><\u200F لو>", "", "1"},
		{"blanks in a marker", "Balo[ 1 ] zumi", "[1] one", "<Balo>n<[ 1 ]>< zumi>", "", "1"},
		{"a raised number", "Balo¹ zumi", "¹ one", "<Balo¹ zumi>", "note_bare_number:¹ bare_number:¹", ""},
		{"a star", "Balo* zumi", "", "<Balo* zumi>", "sign:*", ""},
		{"a printed range", "255-256. Balo zumi", "", "<255-256. Balo zumi>", "printed_number:255-256.", ""},
		{"a printed range in Persian", "۲۵۵ – ۲۵۷ Balo", "", "<۲۵۵ – ۲۵۷ Balo>", "printed_number:۲۵۵ – ۲۵۷", ""},
		{"its own number", "(255) Balo", "", "<(255) Balo>", "printed_number:(255)", ""},
		{"another number", "309 balo zumi", "", "<309 balo zumi>", "other_number:309", ""},
		{"a note that begins inside a line", "Balo[1] zumi[2]", "[1] one [2] two", "<Balo>n<[1]>< zumi[2]>", "note_inside_line:[2] number_without_note:[2]", "1"},
		{"a note that speaks of an earlier one", "Balo[1] zumi[2]", "[1] one\n[2] as in [1]", "<Balo>n<[1]>< zumi>n<[2]>", "", "1,2"},
		{"a note twice", "Balo[1]", "[1] one\n[1] again", "<Balo>n<[1]>", "note_twice:[1]", "1"},
		{"notes without a number", "Balo", "one", "<Balo>", "notes_without_number:", ""},
		{"notes with bare numbers", "Balo[1]", "1. one", "<Balo[1]>", "note_bare_number:1. number_without_note:[1]", ""},
		{"two in one bracket", "Balo[1,2] zumi", "[1] one\n[2] two", "<Balo[1,2] zumi>", "no_words:[1,2]", "1,2"},
		{"two in one bracket, in Persian", "Balo[۱، ۲] zumi", "[۱] one\n[۲] two", "<Balo[۱، ۲] zumi>", "no_words:[۱، ۲]", "۱,۲"},
		{"from one to another", "Balo[1-3] zumi", "[1] one\n[2] two\n[3] three", "<Balo[1-3] zumi>", "note_without_sign:[2] no_words:[1-3]", "1,2,3"},
		{"a full stop in the bracket", "Balo[1.] zumi", "[1] one", "<Balo[1.] zumi>", "no_words:[1.]", "1"},
		{"a no-break space in it", "Balo[\u00A01] zumi", "[1] one", "<Balo[\u00A01] zumi>", "no_words:[\u00A01]", "1"},
		{"a mark of direction in it", "Balo[\u200F1] zumi", "[1] one", "<Balo[\u200F1] zumi>", "no_words:[\u200F1]", "1"},
		{"two brackets that do not belong together", "Balo[1) zumi", "[1] one", "<Balo[1) zumi>", "no_words:[1)", "1"},
		{"curly brackets", "Balo{1} zumi", "[1] one", "<Balo{1} zumi>", "no_words:{1}", "1"},
		{"corners", "Balo<1> zumi", "[1] one", "<Balo<1> zumi>", "no_words:<1>", "1"},
		{"a bracket with nothing in it", "Balo [ ] zumi (…) fe", "", "<Balo [ ] zumi (…) fe>", "no_words:[ ] no_words:(…)", ""},
		{"brackets around a sign", "Balo([1]) zumi", "[1] one", "<Balo(>n<[1]><) zumi>", "no_words:([1])", "1"},
		{"words in other brackets", "Balo {zumi} 【fe】", "", "<Balo {zumi} 【fe】>", "other_brackets:{zumi} other_brackets:【fe】", ""},
		{"a number at a word", "Balo1 zumi.2 fe", "[1] one\n[2] two", "<Balo1 zumi.2 fe>", "number_at_word:1 number_at_word:2", "1,2"},
		{"a number in a circle", "Balo① zumi", "[1] one", "<Balo① zumi>", "note_without_sign:[1] sign:①", "1"},
		{"a note without a sign", "Balo zumi", "[1] one", "<Balo zumi>", "note_without_sign:[1]", "1"},
		{"one of two notes without a sign", "Balo[2] zumi", "[1] one\n[2] two", "<Balo>n<[2]>< zumi>", "note_without_sign:[1]", "1,2"},
		{"a note with nothing in it", "Balo[1] zumi[2]", "[1]\n[2] two", "<Balo>n<[1]>< zumi>n<[2]>", "note_empty:[1]", "1,2"},
		{"notes in two kinds of brackets", "Balo[1] zumi", "[1] one\n(2) two", "<Balo>n<[1]>< zumi>", "note_start:(2)", "1"},
		{"a note that begins with two numbers", "Balo[1] zumi", "[1] one\n[2,3] two", "<Balo>n<[1]>< zumi>", "note_start:[2,3]", "1"},
		{"a note with a bare number after others", "Balo[1] zumi", "[1] one\n2. two", "<Balo>n<[1]>< zumi>", "note_bare_number:2.", "1"},
		{"the number of the Ayah before", "254. Balo zumi", "", "<254. Balo zumi>", "other_number:254.", ""},
		{"that number in brackets", "(254) Balo zumi", "", "<(254) Balo zumi>", "other_number:(254)", ""},
		{"that number in square ones", "[254] Balo zumi", "", "<[254] Balo zumi>", "other_number:[254]", ""},
		{"and with the Surah", "2:254 Balo zumi", "", "<2:254 Balo zumi>", "other_number:2:254", ""},
		{"the right one with another Surah", "3:255. Balo zumi", "", "<3:255. Balo zumi>", "other_number:3:255.", ""},
		{"the right one with its Surah", "2:255. Balo zumi", "", "<2:255. Balo zumi>", "printed_number:2:255.", ""},
		{"a range that does not hold it", "253-254. Balo zumi", "", "<253-254. Balo zumi>", "other_number:253-254.", ""},
		{"behind a mark of direction", "\u200F254. Balo zumi", "", "<\u200F254. Balo zumi>", "other_number:254.", ""},
		{"the wrong number at the end", "Balo zumi. (254)", "", "<Balo zumi. (254)>", "other_number:(254)", ""},
		{"in the brackets of the Quran", "Balo zumi \uFD3F254\uFD3E", "", "<Balo zumi \uFD3F254\uFD3E>", "other_number:\uFD3F254\uFD3E", ""},
		{"the right one at the end", "Balo zumi ۲۵۵.", "", "<Balo zumi ۲۵۵.>", "printed_number:۲۵۵", ""},
		{"a sign that does not end", "Balo[1 zumi", "[1] one", "<Balo[1 zumi>", "open_bracket:[ number_at_word:1", "1"},
		{"a sign at the beginning", "[1] Balo zumi", "[1] one", "n<[1]>< Balo zumi>", "", "1"},
		{"a very long sign", "Balo " + strings.Repeat("*", 500), "", "<Balo " + strings.Repeat("*", 500) + ">", "sign:" + strings.Repeat("*", 200) + "… (cut, 500 characters)", ""},
		{"blanks everywhere", "  Balo\u00A0 zumi \n", "", "<  Balo\u00A0 zumi \n>", "", ""},
	} {
		rd := read(Key{2, 255}, 255, c.raw, c.notes)
		keep := make([]string, len(rd.places))
		var places []string
		for i, p := range rd.places {
			keep[i] = KindText
			places = append(places, p.Why+":"+p.Sign)
			in := map[string]string{"text": c.raw, "notes": c.notes}[p.In]
			if got := string([]rune(in)[p.At : p.At+min(200, utf8.RuneCountInString(p.Sign))]); !strings.HasPrefix(p.Sign, got) {
				t.Errorf("%s: at %d stands %q and not %q", c.name, p.At, got, p.Sign)
			}
		}
		runs, notes := rd.result(keep, false)
		if short(runs) != c.runs {
			t.Errorf("%s: %s, want %s", c.name, short(runs), c.runs)
		}
		if got := strings.Join(places, " "); got != c.places {
			t.Errorf("%s: unclear is %q, want %q", c.name, got, c.places)
		}
		var markers []string
		for _, n := range notes {
			if n.Marker != "" {
				markers = append(markers, n.Marker)
			}
		}
		if got := strings.Join(markers, ","); got != c.numbered {
			t.Errorf("%s: notes %q, want %q", c.name, got, c.numbered)
		}
	}
}

func answered(kind string, r Row, a FindingAnswer) *Answered {
	rd := read(r.Key, r.To, r.Text, r.Notes)
	return &Answered{about1(kind, "", r, FindingDetails{Answers: []string{AnswerRead}, Places: rd.places}), a}
}

func TestAnswers(t *testing.T) {
	for _, c := range []struct {
		name, raw, notes string
		choices          []string
		round            bool
		runs             string
		spoken, without  string
		says             []string // the notes
	}{
		{"added words", "Balo [zumi fe]\u00A0 tar[1] .", "[1] one", nil, false, "<Balo >a<[zumi fe]><\u00A0 tar>n<[1]>< .>", "Balo zumi fe tar .", "Balo tar .", []string{"1=one"}},
		{"the number is a note", "Balo [2]", "", []string{KindNote}, false, "<Balo >n<[2]>", "Balo", "Balo", nil},
		{"the number is a word", "Balo [2] zumi", "", []string{KindAdded}, false, "<Balo >a<[2]>< zumi>", "Balo 2 zumi", "Balo zumi", nil},
		{"open to the next bracket", "Balo [zumi fe [tar] ko", "", []string{KindAdded}, false, "<Balo >a<[zumi fe >a<[tar]>< ko>", "Balo zumi fe tar ko", "Balo ko", nil},
		{"open, and only a sign", "Balo [zumi", "", []string{KindText}, false, "<Balo [zumi>", "Balo [zumi", "Balo [zumi", nil},
		{"closing from the beginning", "Balo zumi] fe", "", []string{KindAdded}, false, "a<Balo zumi]>< fe>", "Balo zumi fe", "fe", nil},
		{"round is added", "Balo (zumi) fe", "", nil, true, "<Balo >a<(zumi)>< fe>", "Balo zumi fe", "Balo fe", nil},
		{"round is text", "Balo (zumi) fe", "", nil, false, "<Balo (zumi) fe>", "Balo (zumi) fe", "Balo (zumi) fe", nil},
		{"a printed number", "255. Balo", "", []string{KindLabel}, false, "l<255.>< Balo>", "Balo", "Balo", nil},
		{"a number of the text", "255 balo", "", []string{KindText}, false, "<255 balo>", "255 balo", "255 balo", nil},
		{"a note inside a line", "Balo[2]", "[1] one [2] two", []string{ChoiceKeep, KindNote, KindNote}, false, "<Balo>n<[2]>", "Balo", "Balo", []string{"1=one", "2=two"}},
		{"which is a reference", "Balo", "[1] one [2] two", []string{ChoiceKeep, KindText}, false, "<Balo>", "Balo", "Balo", []string{"1=one [2] two"}},
		{"notes of two lines", "Balo[1]", "[1] one\n  goes on \n", nil, false, "<Balo>n<[1]>", "Balo", "Balo", []string{"1=one\n  goes on"}},
		{"notes without number", "Balo", " one\n", []string{ChoiceKeep}, false, "<Balo>", "Balo", "Balo", []string{"=one"}},
	} {
		row := Row{Key: Key{2, 255}, To: 255, Text: c.raw, Notes: c.notes}
		s, err := segmentOf(row, 255, 255, answered(FindReading, row, FindingAnswer{Answer: AnswerRead, Choices: c.choices}), c.round)
		if err != nil {
			t.Errorf("%s: %v", c.name, err)
			continue
		}
		var notes []string
		for _, n := range s.Notes {
			notes = append(notes, n.Marker+"="+n.Text)
		}
		if short(s.Runs) != c.runs || s.Spoken != c.spoken || !slices.Equal(notes, c.says) || Spoken(s.Runs, false) != c.without {
			t.Errorf("%s: %s, spoken %q, without %q, notes %q", c.name, short(s.Runs), s.Spoken, Spoken(s.Runs, false), notes)
		}
		if s.Raw != c.raw || s.NotesRaw != c.notes || len(Verify(s, Rules)) != 0 {
			t.Errorf("%s: not as received: %v", c.name, Verify(s, Rules))
		}
	}
}

func TestAnswersThatDoNotFit(t *testing.T) {
	row := Row{Key: Key{2, 255}, To: 255, Text: "Balo [2] zumi", Notes: "[1] one [2] two"}
	f := answered(FindReading, row, FindingAnswer{}).Finding // that note 1 has no sign, the note inside the line, and the number
	for name, a := range map[string]FindingAnswer{
		"another answer":       {Answer: AnswerAccept},
		"too few choices":      {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}},
		"no such choice":       {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote, KindLabel}},
		"a letter is lost":     {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Bal [2] zumi"}}},
		"a letter is changed":  {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Bala "}, {KindNote, "[2]"}, {KindText, " zumi"}}},
		"something is added":   {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Balo [2] zumi!"}}},
		"an empty piece":       {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Balo [2] zumi"}, {KindNote, ""}}},
		"no such kind":         {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{"b", "Balo [2] zumi"}}},
		"nothing left":         {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindLabel, "Balo [2] zumi"}}},
		"words as a note":      {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Balo"}, {KindNote, " [2] zumi"}}},
		"words as a label":     {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Balo [2]"}, {KindLabel, " zumi"}}},
		"a sign as a label":    {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Balo "}, {KindLabel, "[2]"}, {KindText, " zumi"}}},
		"of no note":           {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindText}, Runs: []TextRun{{KindText, "Balo "}, {KindNote, "[2]"}, {KindText, " zumi"}}},
		"plain words as added": {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Balo "}, {KindNote, "[2]"}, {KindAdded, " zumi"}}},
		"passages":             {Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote, KindNote}, Passages: []JoinedPassage{{From: 1, To: 2}}},
	} {
		var no *ErrAnswer
		if err := Check(f, a); !errors.As(err, &no) {
			t.Errorf("%s: %v", name, err)
		}
	}
	good := FindingAnswer{Answer: AnswerRead, Choices: []string{ChoiceKeep, KindNote}, Runs: []TextRun{{KindText, "Balo "}, {KindNote, "[2]"}, {KindText, " zumi"}}}
	if err := Check(f, good); err != nil {
		t.Error("own pieces:", err)
	}
}

// slow is a second reader of a text that shares nothing with the first. It goes through the
// characters one by one, and only knows texts in which everything is certain.
func slow(raw, notes string) (spoken, without string) {
	isNote := map[string]bool{}
	for _, line := range strings.Split(notes, "\n") {
		if line = strings.TrimLeftFunc(line, unicode.IsSpace); strings.HasPrefix(line, "[") {
			if n, _, closed := strings.Cut(line[1:], "]"); closed && strings.Trim(n, "0123456789") == "" {
				isNote[n] = true
			}
		}
	}
	depth := 0
	rs := []rune(raw)
	for i := 0; i < len(rs); i++ {
		switch rs[i] {
		case '[':
			if end := slices.Index(rs[i:], ']'); end > 0 && isNote[string(rs[i+1:i+end])] {
				i += end
				continue
			}
			depth++
		case ']':
			depth--
		default:
			spoken += string(rs[i])
			if depth == 0 {
				without += string(rs[i])
			}
		}
	}
	return strings.Join(strings.Fields(spoken), " "), strings.Join(strings.Fields(without), " ")
}

var scraps = []string{
	"balo", "Zumi", " ", " ", "  ", "\u00A0", "\n", "\r\n", "[", "]", "(", ")", "［", "］", "[1]", "[2]", "[۲]", "(1)", "[ 3 ]", "¹", "*", ".", ",", "255", "255-256", "-",
	"\u200F", "\u200C", "بالو", "বালো", "巴洛", "é", "e\u0301", "<b>", "&amp;", "“", "’", "\"", "…", "\uFEFF", "𝒃", "👨‍👩‍👧",
}

func scramble(r *rand.Rand, of []string) string {
	var b strings.Builder
	for range r.IntN(14) {
		b.WriteString(of[r.IntN(len(of))])
	}
	return b.String()
}

// Whatever is in a text and however it is answered: the pieces in a row are the text.
func TestThePiecesAreAlwaysTheText(t *testing.T) {
	r := rand.New(rand.NewPCG(4, 2))
	clear, open := 0, 0
	tame := []string{"balo", "Zumi", " ", " ", "\n", "[fe]", "[tar [ko] mi]", "[1]", "[2][3]", "[lo[4]]", ",", "بالو", "巴洛", "255"}
	for n := range 60_000 {
		raw, notes := scramble(r, scraps), scramble(r, scraps)
		if n%2 == 0 {
			raw, notes = scramble(r, tame), ""
			for i, says := range []string{"balo", "zumi\n", "[fe]", "tar"} { // each sign has its note
				if sign := fmt.Sprintf("[%d]", i+1); strings.Contains(raw, sign) {
					notes += sign + " " + says + "\n "
				}
			}
		}
		row := Row{Key: Key{2, 255}, To: 255, Text: raw, Notes: notes}
		rd := read(row.Key, row.To, raw, notes)
		choices := make([]string, len(rd.places))
		for i, p := range rd.places {
			choices[i] = p.Choices[r.IntN(len(p.Choices))]
		}
		runs, cut := rd.result(choices, r.IntN(2) == 0)
		joined := ""
		for _, p := range runs {
			joined += p.Text
			if !utf8.ValidString(p.Text) || p.Text == "" {
				t.Fatalf("%q is cut inside a character: %s", raw, short(runs))
			}
		}
		if joined != raw {
			t.Fatalf("%q became %q", raw, joined)
		}
		s, err := NewSegment(row.Key, row.To, raw, notes, runs, cut)
		if err != nil {
			continue
		}
		if wrong := Verify(s, Rules); len(wrong) != 0 {
			t.Fatalf("%q, %q: %v", raw, notes, wrong)
		}
		// No letter of the text is lost on the way to the narrator but in what was taken out.
		out := ""
		for _, p := range runs {
			if p.Kind == KindText || p.Kind == KindAdded {
				out += p.Text
			}
		}
		if letters(out) != letters(s.Spoken) {
			t.Fatalf("%q is spoken as %q", raw, s.Spoken)
		}
		if len(rd.places) > 0 {
			open++
			continue
		}
		if strings.ContainsAny(raw+notes, "［］۲") || strings.Contains(raw, "[ 3 ]") || strings.Contains(notes, "[ 3 ]") || strings.ContainsAny(raw, "()") {
			continue
		}
		clear++
		if spoken, without := slow(raw, notes); spoken != Spoken(runs, true) || without != Spoken(runs, false) {
			t.Fatalf("%q with %q: %q and %q, and the second reader says %q and %q", raw, notes, Spoken(runs, true), Spoken(runs, false), spoken, without)
		}
	}
	if clear < 5000 || open < 5000 {
		t.Errorf("only %d clear texts and %d with places", clear, open)
	}
}

// slowCSV shares nothing with the reader: one switch over the bytes.
func slowCSV(raw []byte) (rows [][]string) {
	row, field, in := []string{}, []byte{}, false
	for i := 0; i < len(raw); i++ {
		switch c := raw[i]; {
		case in && c == '"' && i+1 < len(raw) && raw[i+1] == '"':
			field = append(field, '"')
			i++
		case c == '"':
			in = !in
		case !in && (c == ',' || c == '\n'):
			row = append(row, string(field))
			field = field[:0]
			if c == '\n' {
				rows, row = append(rows, row), []string{}
			}
		case !in && c == '\r':
		default:
			field = append(field, c)
		}
	}
	return rows
}

func TestFilesComeOutAsTheyAre(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 1))
	whole := textstest.Whole(1)
	for i := range whole {
		if s := scramble(r, scraps); visible(s) && i%3 == 0 {
			whole[i].Text, whole[i].Notes = s, scramble(r, scraps)+"\r\n]]>\"\""
		}
	}
	raw := textstest.CSV("french_test", "1.0.2", "2026-12-09 15:13:22", whole)
	f, err := Read(raw)
	if err != nil {
		t.Fatal(err)
	}
	rows := slowCSV(raw)[2:]
	for i, w := range whole {
		got := f.Rows[i]
		if got.Text != w.Text || got.Notes != w.Notes || got.Key != (Key{w.Surah, w.Number}) || got.To != w.Number {
			t.Fatalf("row %d: %q, want %+v", i, got, w)
		}
		if rows[i][3] != got.Text || rows[i][4] != got.Notes {
			t.Fatalf("row %d: the second reader has %q", i, rows[i])
		}
	}
	if len(f.Rows) != 6236 || f.About.ID != "french_test" || f.About.Version != "1.0.2" || f.About.Language != "French" ||
		!f.Released.Equal(time.Date(2026, 12, 9, 15, 13, 22, 0, time.UTC)) || f.Format != FormatQuranEncCSV {
		t.Errorf("%d rows, %+v, %s, %s", len(f.Rows), f.About, f.Released, f.Format)
	}
	x, err := Read(textstest.XML("french_test", "1.0.2", "2026-12-09 15:13:22", whole))
	if err != nil {
		t.Fatal(err)
	}
	for i, w := range whole {
		want := strings.ReplaceAll(w.Text, "\r\n", "\n")
		if x.Rows[i].Text != want && !strings.Contains(w.Text, "\r") {
			t.Fatalf("XML row %d: %q, want %q", i, x.Rows[i].Text, want)
		}
		if x.Rows[i].Key != (Key{w.Surah, w.Number}) {
			t.Fatalf("XML row %d is %s", i, x.Rows[i].Key)
		}
	}
	if x.About.Version != "1.0.2" || x.Released.IsZero() || x.About.Language != "French" || x.Format != FormatQuranEncXML {
		t.Errorf("%+v", x.About)
	}
}

// A field ends with its last character, whatever that is.
func TestEveryCharacterAtTheEndOfAField(t *testing.T) {
	var b strings.Builder
	var want []string
	for c := rune(1); c < 0x20000; c++ {
		if c >= 0xD800 && c < 0xE000 || strings.ContainsRune("\r\n\",", c) {
			continue
		}
		fmt.Fprintf(&b, "\"balo%c\",balo%c\n", c, c)
		want = append(want, "balo"+string(c))
	}
	c := &csvReader{rest: b.String(), line: 1}
	for _, w := range want {
		fields, _, err := c.record()
		if err != nil || len(fields) != 2 || fields[0] != w || fields[1] != w {
			t.Fatalf("%q, want %q twice, %v", fields, w, err)
		}
	}
}

// A text in XML may come in several pieces.
func TestTextsOfSeveralPieces(t *testing.T) {
	f, err := Read([]byte("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<translation_root><sura_list><sura number=\"1\"><aya number=\"1\"><translation><![CDATA[balo ]]]]><![CDATA[> zu]]>mi &amp; <![CDATA[fe]]></translation>" +
		"<footnotes>[1] <![CDATA[to]]>ra</footnotes></aya></sura></sura_list></translation_root>"))
	if err != nil || len(f.Rows) != 1 || f.Rows[0].Text != "balo ]]> zumi & fe" || f.Rows[0].Notes != "[1] tora" {
		t.Fatalf("%+v, %v", f, err)
	}
}

func TestOurOwnFormat(t *testing.T) {
	raw, err := os.ReadFile("testdata/plain.csv")
	if err != nil {
		t.Fatal(err)
	}
	for _, raw := range [][]byte{raw, []byte(byteOrderMark + strings.ReplaceAll(string(raw), "\n", "\r\n"))} {
		f, err := Read(raw)
		if err != nil {
			t.Fatal(err)
		}
		if f.Format != FormatPlainCSV || f.About.Language != "fr" || f.About.Version != "2nd edition" || f.About.ID != "balo" || f.Released.Year() != 2024 {
			t.Errorf("%+v", f)
		}
		if len(f.Rows) != 4 || f.Rows[2].Key != (Key{1, 3}) || f.Rows[2].To != 4 || f.Rows[1].Text != `Balo "zumi" fe[1], tar.` || !strings.HasPrefix(f.Rows[1].Notes, "[1] Balo") {
			t.Errorf("%+v", f.Rows)
		}
	}
}

func TestFilesThatAreRefused(t *testing.T) {
	head := "id,sura,aya,translation,footnotes\r\n"
	for name, c := range map[string]struct {
		raw, code string
		line      int
	}{
		"UTF-16":                         {"\xFF\xFEi\x00", "not_utf8", 1},
		"Latin 1":                        {head + "1,1,1,balo,\r\n2,1,2,\"b\xE9lo\",\r\n", "not_utf8", 3},
		"half a character":               {head + "1,1,1,balo\xE2\x80,\r\n", "not_utf8", 2},
		"a NUL":                          {head + "1,1,1,ba\x00lo,\r\n", "not_utf8", 2},
		"no header":                      {"1,1,1,balo,\r\n", "unknown_format", 1},
		"another header":                 {"id,sura,aya,translation\r\n", "unknown_format", 1},
		"semicolons":                     {"id;sura;aya;translation;footnotes\r\n1;1;1;balo;\r\n", "unknown_format", 1},
		"an open quotation mark":         {head + "1,1,1,\"balo,\r\n2,1,2,zumi,\r\n", "not_csv", 2},
		"a mark in a bare field":         {head + "1,1,1,ba\"lo,\r\n", "not_csv", 2},
		"something behind the mark":      {head + "1,1,1,\"balo\"x,\r\n", "not_csv", 2},
		"a field too many":               {head + "1,1,1,balo,zumi,fe\r\n", "not_csv", 2},
		"a field too few":                {head + "1,1,1,balo\r\n", "not_csv", 2},
		"no number":                      {head + "1,1,one,balo,\r\n", "no_number", 2},
		"a number with a sign":           {head + "1,+1,1,balo,\r\n", "no_number", 2},
		"a lone carriage return":         {head + "1,1,1,balo\rzumi,\r\n", "not_csv", 2},
		"too long":                       {head + "1,1,1," + strings.Repeat("balo", 20_000) + ",\r\n", "text_too_long", 2},
		"too many rows":                  {head + strings.Repeat("1,1,1,balo,\r\n", maxRows+1), "too_many_rows", maxRows + 2},
		"XML of somebody else":           {"<quran><sura/></quran>", "unknown_format", 1},
		"XML that is broken":             {"<translation_root><sura_list><sura number=\"1\">", "not_xml", 1},
		"XML with a tag in a text":       {"<translation_root><sura_list><sura number=\"1\"><aya number=\"1\"><translation>balo <b>zumi</b></translation>", "unknown_format", 1},
		"XML with a comment":             {"<translation_root><sura_list><sura number=\"1\"><aya number=\"1\"><translation>balo <!-- --> zumi</translation></aya></sura></sura_list></translation_root>", "unknown_format", 1},
		"XML with an instruction":        {"<translation_root><sura_list><sura number=\"1\"><aya number=\"1\"><translation>balo <?lost fe?>zumi</translation></aya></sura></sura_list></translation_root>", "unknown_format", 1},
		"XML with one elsewhere":         {"<translation_root><?lost fe?><sura_list><sura number=\"1\"><aya number=\"1\"><translation>balo</translation></aya></sura></sura_list></translation_root>", "unknown_format", 1},
		"XML with a comment beside":      {"<translation_root><sura_list><sura number=\"1\"><aya number=\"1\"><!-- fe --><translation>balo</translation></aya></sura></sura_list></translation_root>", "unknown_format", 1},
		"XML with a declaration":         {"<translation_root><sura_list><sura number=\"1\"><aya number=\"1\"><translation>balo <!ELEMENT fe>zumi</translation></aya></sura></sura_list></translation_root>", "unknown_format", 1},
		"XML with words in an attribute": {"<translation_root><sura_list><sura number=\"1\"><aya number=\"1\"><translation more=\"fe\">balo</translation></aya></sura></sura_list></translation_root>", "unknown_format", 1},
		"XML of a namespace":             {"<translation_root xmlns:x=\"y\"><sura_list><sura number=\"1\"><aya number=\"1\"><x:translation>balo</x:translation></aya></sura></sura_list></translation_root>", "unknown_format", 1},
		"XML with two texts":             {"<translation_root><sura_list><sura number=\"1\"><aya number=\"1\"><translation>balo</translation><translation>zumi</translation>", "unknown_format", 1},
		"XML with an entity":             {"<!DOCTYPE x [<!ENTITY a \"b\">]><translation_root/>", "unknown_format", 1},
		"XML with an unknown one":        {"<translation_root><meta><id>&a;</id></meta></translation_root>", "not_xml", 1},
		"an empty file":                  {"", "unknown_format", 1},
	} {
		_, err := Read([]byte(c.raw))
		var no *Refusal
		if !errors.As(err, &no) || no.Problems[0].Code != c.code || no.Problems[0].Line != c.line {
			t.Errorf("%s: %v %+v", name, err, no)
		}
	}
	if _, err := Read(make([]byte, MaxFile+1)); err == nil {
		t.Error("a file that is too large is taken")
	}
}

func rowsOf(list []textstest.Ayah) []Row {
	out := make([]Row, len(list))
	for i, a := range list {
		out[i] = Row{Key: Key{a.Surah, a.Number}, To: a.Number, Text: a.Text, Notes: a.Notes, Line: i + 13}
	}
	return out
}

func TestMatchingByTheKey(t *testing.T) {
	whole := rowsOf(textstest.Whole(2))
	mixed := slices.Clone(whole)
	rand.New(rand.NewPCG(1, 2)).Shuffle(len(mixed), func(i, j int) { mixed[i], mixed[j] = mixed[j], mixed[i] })
	got, err := Match(mixed, quran)
	if err != nil || !slices.Equal(got, whole) {
		t.Fatal("the order of the rows counts", err)
	}
	for name, c := range map[string]struct {
		change func([]Row) []Row
		want   string
	}{
		"missing":          {func(r []Row) []Row { return slices.Delete(r, 100, 101) }, "missing " + whole[100].String()},
		"two are missing":  {func(r []Row) []Row { return append(r[:7:7], r[9:]...) }, "missing 2:1 missing 2:2"},
		"blank":            {func(r []Row) []Row { r[7].Text = " \u00A0\u200F\n"; return r }, "blank 2:1"},
		"twice":            {func(r []Row) []Row { return append(r, r[8]) }, "twice 2:2"},
		"twice for one":    {func(r []Row) []Row { r[8].Ayah, r[8].To = 1, 1; return r }, "twice 2:1 missing 2:2"},
		"no such Ayah":     {func(r []Row) []Row { return append(r, Row{Key: Key{1, 8}, To: 8, Text: "balo"}) }, "unknown_ayah 1:8"},
		"no such Surah":    {func(r []Row) []Row { return append(r, Row{Key: Key{115, 1}, To: 1, Text: "balo"}) }, "unknown_ayah 115:1"},
		"beyond the Surah": {func(r []Row) []Row { r[6].To = 8; return r }, "unknown_ayah 1:7-8 missing 1:7"},
		"backwards":        {func(r []Row) []Row { r[6].To = 6; return r }, "unknown_ayah 1:7-6 missing 1:7"},
		"a range over one": {func(r []Row) []Row { r[7].To = 2; return r }, "twice 2:2"},
	} {
		_, err := Match(c.change(slices.Clone(whole)), quran)
		var no *Refusal
		if !errors.As(err, &no) {
			t.Errorf("%s: %v", name, err)
			continue
		}
		var says []string
		for _, p := range no.Problems {
			says = append(says, p.Code+" "+p.Ayah)
		}
		if strings.Join(says, " ") != c.want {
			t.Errorf("%s: %q, want %q", name, says, c.want)
		}
	}
}

func kinds(found []Finding) string {
	var out []string
	for _, f := range found {
		out = append(out, strings.TrimSpace(fmt.Sprintf("%s %d:%d-%d %s", f.Kind, f.Surah, f.From, f.To, f.Pattern)))
	}
	return strings.Join(out, "; ")
}

const long = "Balo zumi fenako tarilo gosume pidara belu konari"

func TestFindings(t *testing.T) {
	if got := kinds(Find(rowsOf(textstest.Whole(3)), AboutFile{Language: "French"}, french, "", quran)); got != "" {
		t.Fatalf("a clean file: %s", got)
	}
	set := func(k Key, text, notes string) func([]Row) {
		return func(rows []Row) {
			i := slices.IndexFunc(rows, func(r Row) bool { return r.Key == k })
			rows[i].Text, rows[i].Notes = text, notes
		}
	}
	both := func(a, b func([]Row)) func([]Row) { return func(r []Row) { a(r); b(r) } }
	for name, c := range map[string]struct {
		change func([]Row)
		want   string
	}{
		"the same under two": {both(set(Key{2, 26}, long, ""), set(Key{2, 27}, long, "")), "joined 2:26-27 same_words"},
		// 94:5 and 94:6 are nearly the same in Arabic: still a question.
		"short, and the same":         {both(set(Key{94, 5}, "Balo zumi.", ""), set(Key{94, 6}, "Balo zumi!", "")), "joined 94:5-6 same_words"},
		"other numbers of notes":      {both(set(Key{2, 26}, long+"[1]", "[1] balo"), set(Key{2, 27}, long+"[2]", "[2] balo")), "joined 2:26-27 same_words"},
		"the next has it all":         {both(set(Key{2, 26}, long, ""), set(Key{2, 27}, "Korima. "+long+" bazo", "")), "joined 2:26-27 contained"},
		"the sign for joined":         {both(set(Key{2, 27}, "*", ""), set(Key{2, 28}, " * ", "")), "joined 2:26-28 sign"},
		"the sign at the beginning":   {set(Key{2, 1}, "*", ""), "joined 2:1-2 sign"},
		"a printed range":             {set(Key{74, 40}, "40-42. "+long, ""), "joined 74:40-42 printed_range; reading 74:40-40 printed_number"},
		"not beyond the Surah":        {both(set(Key{5, 120}, long, ""), set(Key{6, 1}, long, "")), ""},
		"far away, other Arabic":      {both(set(Key{2, 26}, long, ""), set(Key{5, 99}, long, "")), "copy 5:99-99"},
		"far away, the same Arabic":   {both(set(Key{2, 5}, long, ""), set(Key{31, 5}, long, "")), ""},
		"a wrong number in front":     {set(Key{2, 26}, "25. "+long, ""), "reading 2:26-26 other_number"},
		"an Ayah in Arabic":           {set(Key{2, 26}, strings.Repeat("بالو زومي فه تار ", 4), ""), "script 2:26-26 other_script"},
		"a part of it in Arabic":      {set(Key{2, 26}, "Balo zumi fenako tarilo gosume بالو زومي فه تار بالو زومي", ""), "script 2:26-26 other_script"},
		"a word of it in Arabic":      {set(Key{2, 26}, long+" بالو", ""), ""},
		"no letter at all":            {both(set(Key{108, 2}, "-", ""), set(Key{112, 2}, "…", "")), "script 108:2-2 no_letter; script 112:2-2 no_letter"},
		"a note beside the sign":      {set(Key{2, 27}, "*", "[1] balo"), "joined 2:26-27 sign sign_with_notes"},
		"far too short":               {set(Key{2, 282}, "Balo zumi fenako.", ""), "length 2:282-282"},
		"far too long":                {set(Key{2, 1}, strings.Repeat(long+" ", 12), ""), "length 2:1-1"},
		"HTML":                        {set(Key{2, 26}, long+" <i>balo</i>&nbsp;", ""), "markup 2:26-26 &nbsp; </i> <i>"},
		"Markdown in a note":          {set(Key{2, 26}, long+"[1]", "[1] **balo**"), "markup 2:26-26 **"},
		"smaller than, and an &":      {set(Key{2, 26}, long+" 1 < 2 & 3 > 2 fe", ""), ""},
		"a soft hyphen":               {set(Key{2, 26}, long+"ba\u00ADlo", ""), "characters 2:26-26 U+00AD"},
		"a broken character":          {set(Key{2, 26}, long+" b\uFFFDlo", ""), "characters 2:26-26 U+FFFD"},
		"a carriage return in a note": {set(Key{2, 26}, long+"[1]", "[1] balo\r\nzumi"), "characters 2:26-26 U+000D"},
		"a Cyrillic letter in a word": {set(Key{2, 26}, long+" b\u0430lo", ""), "characters 2:26-26 U+0430"},
		"joiners of Persian":          {set(Key{2, 26}, long+" ba\u200Clo\u200F", ""), ""},
		"round brackets":              {both(set(Key{2, 26}, long+" (balo)", ""), set(Key{2, 30}, long+" zumi (fe) (ta)", "")), "round_brackets 0:0-0; joined"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			rows := rowsOf(textstest.Whole(3))
			c.change(rows)
			got := kinds(Find(rows, AboutFile{Language: "French"}, french, "", quran))
			if name == "round brackets" {
				got, c.want = strings.Split(got, ";")[0], "round_brackets 0:0-0"
			}
			if got != c.want {
				t.Errorf("%q, want %q", got, c.want)
			}
		})
	}
}

func TestAStretchThatIsOneOff(t *testing.T) {
	for _, by := range []int{1, -1} {
		rows := rowsOf(textstest.Whole(5))
		was := slices.Clone(rows)
		for i := 400; i < 440; i++ { // in Surah 3
			rows[i].Text, rows[i].Notes = was[i+by].Text, was[i+by].Notes
		}
		var hit bool
		for _, f := range Find(rows, AboutFile{}, french, "", quran) {
			hit = hit || f.Kind == FindShifted && f.Details.Offset == by && f.Surah == rows[420].Surah && f.From >= rows[395].Ayah && f.To <= rows[445].Ayah
		}
		if !hit {
			t.Errorf("a text that is off by %d is not found", by)
		}
	}
}

func TestTheLanguage(t *testing.T) {
	say := func(text string) []Row {
		rows := rowsOf(textstest.Whole(6))
		for i := range rows {
			rows[i].Text = text
		}
		return rows
	}
	persian, english := Language{"fa", "Persian"}, Language{"en", "English"}
	for name, c := range map[string]struct {
		rows  []Row
		about AboutFile
		as    Language
		want  string
	}{
		"as it should be":        {say("le balo et la zumi de fe"), AboutFile{Language: "French"}, french, ""},
		"a tag":                  {say("le balo et la zumi de fe"), AboutFile{Language: "fr"}, french, ""},
		"it says another":        {say("balo zumi"), AboutFile{Language: "English"}, french, "named"},
		"English words":          {say("the balo and the zumi of the fe"), AboutFile{}, french, "words"},
		"French words":           {say("le balo et la zumi de fe"), AboutFile{}, english, "words"},
		"other letters":          {say("the balo and the zumi of the fe"), AboutFile{Language: "Persian"}, persian, "script,words"},
		"Arabic words in fa":     {say("بالو من في على ما لا"), AboutFile{Language: "Persian"}, persian, "words"},
		"a language of no words": {say("balo zumi"), AboutFile{}, Language{"sw", "Swahili"}, ""},
	} {
		f := findLanguage(c.rows, c.about, c.as)
		got := ""
		if f != nil {
			got = strings.Join(f.Details.Why, ",")
		}
		if got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}

// answerAll gives each finding the first answer that works.
func answerAll(found []Finding) []Answered {
	out := make([]Answered, len(found))
	for i, f := range found {
		a := FindingAnswer{Answer: f.Details.Answers[0]}
		switch f.Kind {
		case FindReading:
			for _, p := range f.Details.Places {
				a.Choices = append(a.Choices, p.Choices[0])
			}
		case FindJoined:
			a.Passages = []JoinedPassage{{From: f.From, To: f.To, TextOf: f.From}}
		}
		out[i] = Answered{f, a}
	}
	return out
}

// A whole Surah in other letters, also in a file whose language has a script of its own.
func TestASurahInOtherLetters(t *testing.T) {
	arabic := func(s string) string {
		return strings.Map(func(c rune) rune {
			if c >= 'a' && c <= 'z' {
				return 'ف' + (c-'a')%8
			}
			return c
		}, strings.ToLower(s))
	}
	rows := rowsOf(textstest.Whole(8))
	for i := range rows {
		if rows[i].Surah == 36 {
			rows[i].Text = arabic(rows[i].Text)
		}
	}
	n := strings.Count(kinds(Find(rows, AboutFile{}, french, "", quran)), "other_script")
	for i := range rows { // the other way: a Persian file with a Surah in Latin letters
		if rows[i].Surah != 36 {
			rows[i].Text = arabic(rows[i].Text)
		} else {
			rows[i].Text = "Balo zumi fe"
		}
	}
	m := strings.Count(kinds(Find(rows, AboutFile{}, Language{Tag: "fa", English: "Persian"}, "", quran)), "other_script")
	// More than half in other letters: those are asked about, not the ones that are right.
	wrong := 0
	for i := range rows {
		if rows[i].Surah < 36 {
			rows[i].Text = "Balo zumi fe tar konari gosume pidara fenako tarilo belu"
			wrong++
		}
	}
	found := Find(rows, AboutFile{}, Language{Tag: "fa", English: "Persian"}, "", quran)
	k := 0
	for _, f := range found {
		if f.Kind == FindScript && f.Surah <= 36 {
			k++
		} else if f.Kind == FindScript {
			t.Fatalf("%d:%d is right", f.Surah, f.From)
		}
	}
	if n != 83 || m != 83 || k != wrong+83 {
		t.Errorf("%d and %d of the 83 Ayahs, %d of %d", n, m, k, wrong+83)
	}
}

func TestBuilding(t *testing.T) {
	list := textstest.Whole(7)
	set := func(s, a int16, text, notes string) {
		textstest.Set(list, s, a, func(r *textstest.Ayah) { r.Text, r.Notes = text, notes })
	}
	set(2, 26, long+"[1]", "[1] balo")
	set(2, 27, long+"[2]", "[2] balo")
	set(2, 28, long+"[2]", "[2] balo")
	set(3, 8, "*", "")
	set(3, 100, long+" ", "")
	set(3, 101, " "+long, "") // the one that is taken, in the middle
	set(3, 102, long+"  ", "")
	set(4, 5, "Balo (zumi) fe tar.", "")
	set(74, 40, "40-42. "+long, "")
	set(74, 41, "*", "")
	set(74, 42, "*", "")
	set(94, 5, "Balo zumi.", "")
	set(94, 6, "Balo zumi.", "")
	rows, err := Match(rowsOf(list), quran)
	if err != nil {
		t.Fatal(err)
	}
	answers := answerAll(Find(rows, AboutFile{}, french, "", quran))
	for i := range answers {
		switch a := &answers[i]; {
		case a.Kind == FindJoined && a.Surah == 2:
			a.Answer.Passages = []JoinedPassage{{From: 27, To: 28}} // of three that look alike, two are one
		case a.Kind == FindJoined && a.Surah == 3 && a.From == 100:
			a.Answer.Passages = []JoinedPassage{{From: 100, To: 102, TextOf: 101}}
		case a.Kind == FindRound:
			a.Answer = FindingAnswer{Answer: AnswerAdded}
		case a.Kind == FindJoined && a.Surah == 94:
			a.Answer = FindingAnswer{Answer: AnswerSeparate}
		}
	}
	segments, err := Build(rows, answers, quran)
	if err != nil {
		t.Fatal(err)
	}
	at := map[string]Segment{}
	for _, s := range segments {
		at[fmt.Sprintf("%d:%d-%d", s.Surah, s.From, s.To)] = s
	}
	if len(segments) != 6236-1-1-2-2 {
		t.Errorf("%d segments", len(segments))
	}
	for name, text := range map[string]string{
		"2:26-26": long, "2:27-28": long, "3:7-8": "", "74:40-42": long, "94:5-5": "Balo zumi.", "94:6-6": "Balo zumi.",
	} {
		if s, ok := at[name]; !ok || text != "" && s.Spoken != text {
			t.Errorf("%s: %q", name, s.Spoken)
		}
	}
	if s := at["2:27-28"]; s.NotesRaw != "[2] balo" || s.Notes[0].Marker != "2" {
		t.Errorf("the notes of 2:27: %+v", s)
	}
	if s := at["3:100-102"]; s.Raw != " "+long {
		t.Errorf("the text of 3:101 for three: %q", s.Raw)
	}
	if s := at["4:5-5"]; len(s.Runs) != 3 || s.Runs[1] != (TextRun{KindAdded, "(zumi)"}) {
		t.Errorf("round brackets that are added words: %+v", s.Runs)
	}
	// Every text of the file is in a segment to the last byte, but for signs and copies.
	for _, r := range rows {
		s, ok := at[fmt.Sprintf("%s-%d", r.Key, r.To)]
		if ok && (s.Raw != r.Text || s.NotesRaw != r.Notes) {
			t.Fatalf("%s: %q is not %q", r.Key, s.Raw, r.Text)
		}
	}

	// A person has to have answered all of it, and to what this program sees.
	for name, change := range map[string]func([]Answered) []Answered{
		"a joined one is missing": func(a []Answered) []Answered {
			return slices.DeleteFunc(a, func(a Answered) bool { return a.Kind == FindJoined && a.Surah == 3 })
		},
		"a reading is missing": func(a []Answered) []Answered {
			return slices.DeleteFunc(a, func(a Answered) bool { return a.Kind == FindReading })
		},
		"other places": func(a []Answered) []Answered {
			i := slices.IndexFunc(a, func(a Answered) bool { return a.Kind == FindReading })
			a[i].Details.Places = slices.Clone(a[i].Details.Places)
			a[i].Details.Places[0].Sign = "[7]"
			return a
		},
	} {
		if _, err := Build(rows, change(slices.Clone(answers)), quran); !errors.Is(err, ErrOtherRules) && err == nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	if err := Complete(segments[:len(segments)-1], quran); err == nil {
		t.Error("the last segment is missing and nobody says so")
	}
	if err := Complete(slices.Delete(slices.Clone(segments), 50, 51), quran); err == nil {
		t.Error("a segment is missing and nobody says so")
	}
}

// What somebody says about round brackets is what is done, and by both answers.
func TestRoundBracketsAsAnswered(t *testing.T) {
	list := textstest.Whole(7)
	textstest.Set(list, 1, 2, func(r *textstest.Ayah) { r.Text, r.Notes = "Balo (zumi) fe tar.", "" })
	rows := rowsOf(list)
	for answer, spoken := range map[string][2]string{AnswerAdded: {"Balo zumi fe tar.", "Balo fe tar."}, AnswerText: {"Balo (zumi) fe tar.", "Balo (zumi) fe tar."}} {
		answers := answerAll(Find(rows, AboutFile{}, french, "", quran))
		if len(answers) != 1 || answers[0].Kind != FindRound {
			t.Fatalf("%+v", answers)
		}
		answers[0].Answer = FindingAnswer{Answer: answer}
		segments, err := Build(rows, answers, quran)
		if err != nil {
			t.Fatal(err)
		}
		i := slices.IndexFunc(segments, func(s Segment) bool { return s.Surah == 1 && s.From == 2 })
		if got := segments[i]; got.Spoken != spoken[0] || Spoken(got.Runs, false) != spoken[1] {
			t.Errorf("%s: %q, and %q without", answer, got.Spoken, Spoken(got.Runs, false))
		}
	}
}

// The rules of a number stay what they are. If this fails, do not change what is expected: all
// texts that were made by rules 1 would be withdrawn in the first night. Add rules 2.
func TestTheRulesOfANumberStay(t *testing.T) {
	row := Row{Key: Key{2, 5}, To: 5, Text: "255. Balo\u00A0 [zumi［fe］ {tar} (ko)][1]\n belu【lo】 (vani)\u200F moka ", Notes: " [1] Lomi (dera).\n goes on \n"}
	runs := []TextRun{{KindLabel, "255."}, {KindText, " Balo\u00A0 "}, {KindAdded, "[zumi［fe］ {tar} (ko)]"}, {KindNote, "[1]"}, {KindText, "\n belu"}, {KindAdded, "【lo】"}, {KindText, " (vani)\u200F moka "}}
	s, err := NewSegment(row.Key, 5, row.Text, row.Notes, runs, []TextNote{{"1", "Lomi (dera).\n goes on"}})
	if err != nil {
		t.Fatal(err)
	}
	if s.Spoken != "Balo zumife tar ko belulo (vani)\u200F moka" {
		t.Errorf("%q", s.Spoken)
	}
	if got := s.RawSHA + " " + s.SpokenSHA + " " + s.SpokenWithoutAdded + " " + Whole([]Segment{s}); got != goldenOfRules1 {
		t.Errorf("%s", got)
	}

	// Under other rules the text that is there stays right by its own.
	rulebook[2] = rules{func(runs []TextRun, _ bool) string { return "balo" }, func(string, []TextNote) bool { return true }}
	t.Cleanup(func() { delete(rulebook, 2) })
	if len(Verify(s, 1)) != 0 || len(Verify(s, 2)) == 0 || len(Verify(s, 3)) == 0 || KnowsRules(3) || !KnowsRules(1) {
		t.Error(Verify(s, 1), Verify(s, 2), Verify(s, 3))
	}
}

func TestNothingToRead(t *testing.T) {
	for text, want := range map[string]string{"[1]": "nothing_to_read", " [1]\n": "nothing_to_read", "*": "", "-": "", "Balo[1]": "", strings.Repeat("balo¹ ", 300): "too_unclear"} {
		err := Readable([]Row{{Key: Key{108, 2}, To: 2, Text: text, Notes: "[1] Lomi.", Line: 7}})
		var no *Refusal
		if got := ""; errors.As(err, &no) {
			if got = no.Problems[0].Code; got != want || no.Problems[0].Ayah != "108:2" || no.Problems[0].Line != 7 {
				t.Errorf("%q: %+v", text, no)
			}
		} else if want != "" || err != nil {
			t.Errorf("%q: %v", text, err)
		}
	}
}

// Nothing is said back in full that can be as long as a file.
func TestWhatIsRepeatedIsShort(t *testing.T) {
	huge := strings.Repeat("balo", 300_000)
	head := "id,sura,aya,translation,footnotes\r\n"
	meta := func(name string) string {
		return "# " + name + ": " + huge + "\nsurah,ayah_from,ayah_to,text,notes\n1,1,,balo,\n"
	}
	for name, raw := range map[string]string{
		"a number": head + "1," + huge + ",1,balo,\r\n", "an element": "<translation_root><" + huge + "/>", "an end": "<translation_root></" + huge + ">",
		"an attribute": "<translation_root><sura_list><sura " + huge + "=\"1\">", "the number of a Surah": "<translation_root><sura_list><sura number=\"" + huge + "\">",
		"id": meta("id"), "version": meta("version"),
	} {
		_, err := Read([]byte(raw))
		var no *Refusal
		if !errors.As(err, &no) || len(no.Problems[0].Message) > 1000 || len(no.Problems[0].Ayah) > 100 {
			t.Errorf("%s: %.300v", name, err)
		}
	}
	for _, name := range []string{"title", "language", "released", "url"} {
		f, err := Read([]byte(meta(name)))
		if err != nil {
			t.Fatal(err)
		}
		if said := f.About.Title + f.About.Language + f.About.Released + f.About.URL; !strings.HasPrefix(said, "balobalo") || len(said) > 300 || !strings.HasSuffix(said, "… (cut, 1200000 characters)") {
			t.Errorf("%s: %.400s", name, said)
		}
	}
	if _, err := ReadMapping([]byte(strings.Join(mappingHeader, ",")+"\n1,1,1,1,"+huge[:900_000]+"\n"), quran); err == nil || len(err.Error()) > 1000 {
		t.Errorf("a mapping: %.300v", err)
	}
	if s := shortened(strings.Repeat("巴", 200)); s != strings.Repeat("巴", 200) {
		t.Error("200 characters are cut")
	}
}

func TestPassagesThatAreRefused(t *testing.T) {
	text := func(a int16, raw string) ReceivedText { return ReceivedText{2, a, a, raw, ""} }
	f := Finding{Kind: FindJoined, Surah: 2, From: 5, To: 8, Details: FindingDetails{
		Answers: []string{AnswerJoined}, Texts: []ReceivedText{text(5, "balo"), text(6, "balo"), text(7, "Balo"), text(8, "*")},
	}}
	for name, c := range map[string]struct {
		is []JoinedPassage
		ok bool
	}{
		"all":               {[]JoinedPassage{{5, 8, 7}}, true},
		"two passages":      {[]JoinedPassage{{5, 6, 0}, {7, 8, 7}}, true},
		"none":              {nil, false},
		"without the sign":  {[]JoinedPassage{{5, 7, 5}}, false},
		"one alone":         {[]JoinedPassage{{5, 5, 5}, {7, 8, 7}}, false},
		"twice":             {[]JoinedPassage{{5, 7, 5}, {7, 8, 7}}, false},
		"not said which":    {[]JoinedPassage{{5, 8, 0}}, false},
		"the sign as text":  {[]JoinedPassage{{5, 8, 8}}, false},
		"text of elsewhere": {[]JoinedPassage{{5, 6, 0}, {7, 8, 5}}, false},
		"beyond":            {[]JoinedPassage{{5, 9, 5}}, false},
		"backwards":         {[]JoinedPassage{{8, 5, 5}}, false},
	} {
		if err := Check(f, FindingAnswer{Answer: AnswerJoined, Passages: c.is}); (err == nil) != c.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestVerifyNoticesEveryChange(t *testing.T) {
	good, err := NewSegment(Key{2, 5}, 5, "Balo [zumi][1] fe", "[1] tar", []TextRun{{KindText, "Balo "}, {KindAdded, "[zumi]"}, {KindNote, "[1]"}, {KindText, " fe"}}, []TextNote{{"1", "tar"}})
	if err != nil || len(Verify(good, Rules)) != 0 {
		t.Fatal(err, Verify(good, Rules))
	}
	for name, change := range map[string]func(*Segment){
		"a letter of the text":       func(s *Segment) { s.Raw = "Bala [zumi][1] fe" },
		"a blank":                    func(s *Segment) { s.Raw += " " },
		"a letter of the notes":      func(s *Segment) { s.NotesRaw = "[1] tor" },
		"a word moves to the notes":  func(s *Segment) { s.Raw, s.NotesRaw = "Balo [zumi][1]", " fe[1] tar" },
		"a piece":                    func(s *Segment) { s.Runs[0].Text = "Bala " },
		"the kind of a piece":        func(s *Segment) { s.Runs[1].Kind = KindText },
		"a marker is taken for text": func(s *Segment) { s.Runs[2].Kind = KindAdded },
		"the spoken text":            func(s *Segment) { s.Spoken = "Balo zumi" },
		"the spoken text and sum":    func(s *Segment) { s.Spoken = "Balo zumi"; s.SpokenSHA = fingerprint(s.Spoken) },
		"the text, runs and sum": func(s *Segment) {
			s.Raw, s.Runs[0].Text = "Bala [zumi][1] fe", "Bala "
			s.RawSHA = rawFingerprint(s.Raw, s.NotesRaw)
		},
		"the sum without the added":  func(s *Segment) { s.SpokenWithoutAdded = s.SpokenSHA },
		"a note loses its end":       func(s *Segment) { s.Notes = []TextNote{{"1", "ta"}} },
		"a note loses its beginning": func(s *Segment) { s.Notes = []TextNote{{"1", "ar"}} },
		"a note is gone":             func(s *Segment) { s.Notes = nil },
		"the number of a note":       func(s *Segment) { s.Notes = []TextNote{{"", "tar"}} },
		"a note":                     func(s *Segment) { s.Notes = []TextNote{{"1", "tor"}} },
	} {
		s := good
		s.Runs = slices.Clone(good.Runs)
		if change(&s); len(Verify(s, Rules)) == 0 {
			t.Errorf("%s can be changed", name)
		}
	}
	if rawFingerprint("Balo", "zumi") == rawFingerprint("Balozumi", "") {
		t.Error("a word can move from the text to the notes")
	}
	for _, runs := range [][]TextRun{{{KindText, "Balo"}}, {{KindText, "Balo zum"}}, {{KindText, "Balo zumi fe"}}, {{KindText, "Balo "}, {KindText, ""}, {KindText, "zumi"}}, {{KindText, "zumi"}, {KindText, "Balo "}}, nil} {
		if _, err := NewSegment(Key{2, 5}, 5, "Balo zumi", "", runs, nil); err == nil {
			t.Errorf("%v are taken for the pieces of \"Balo zumi\"", runs)
		}
	}
	// What changes a segment as a whole, sums and all, changes the sum over the version.
	if other, _ := NewSegment(Key{2, 5}, 5, "Balo", "", []TextRun{{KindText, "Balo"}}, nil); Whole([]Segment{good}) == Whole([]Segment{other}) || Whole([]Segment{good}) == Whole(nil) {
		t.Error("an exchanged segment is not seen")
	}
}

func seg(t *testing.T, a, to int16, raw, notes string) Segment {
	t.Helper()
	row := Row{Key: Key{2, a}, To: a, Text: raw, Notes: notes}
	rd := read(row.Key, a, raw, notes)
	if len(rd.places) > 0 {
		t.Fatalf("%q is not clear", raw)
	}
	runs, list := rd.result(nil, false)
	s, err := NewSegment(row.Key, to, raw, notes, runs, list)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestComparing(t *testing.T) {
	before := []Segment{
		seg(t, 1, 1, "Balo zumi", ""), seg(t, 2, 2, "Balo[1] zumi", "[1] fe"), seg(t, 3, 3, "Balo[1] zumi", "[1] fe"), seg(t, 4, 4, "Balo [fe] zumi", ""),
		seg(t, 5, 5, "Balo  zumi", ""), seg(t, 6, 7, "Balo", ""), seg(t, 8, 8, "Balo", ""), seg(t, 9, 9, "Balo", ""), seg(t, 10, 10, "Balo [fe]", ""), seg(t, 11, 11, "Balo", ""),
	}
	after := []Segment{
		seg(t, 1, 1, "Balo zumi", ""), seg(t, 2, 2, "Balo[2] zumi", "[2] fe"), seg(t, 3, 3, "Balo[1] zumi", "[1] ta"), seg(t, 4, 4, "Balo fe zumi", ""),
		seg(t, 5, 5, "Balo zumi", ""), seg(t, 6, 6, "Balo", ""), seg(t, 7, 7, "Balo", ""), seg(t, 8, 9, "Balo", ""), seg(t, 10, 10, "Balo [ta]", ""), seg(t, 11, 11, "Bala", ""),
	}
	var got []string
	for _, c := range Compare(before, after) {
		got = append(got, fmt.Sprintf("%d-%d %s %t %t", c.From, c.To, c.Kind, c.WithAdded, c.WithoutAdded))
	}
	want := []string{
		"2-2 notes false false", "3-3 notes false false", "4-4 spoken false true", "5-5 text false false",
		"6-7 spoken true true", "8-9 spoken true true", "10-10 spoken true false", "11-11 spoken true true",
	}
	if !slices.Equal(got, want) {
		t.Errorf("got\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

func TestDifferencesAreBothTexts(t *testing.T) {
	if got := Differences("Balo zumi fe, tar.", "Balo zuma fe tar."); !reflect.DeepEqual(got, []TextPiece{
		{"same", "Balo "}, {"removed", "zumi"}, {"added", "zuma"}, {"same", " fe"}, {"removed", ","}, {"same", " tar."},
	}) {
		t.Errorf("%+v", got)
	}
	r := rand.New(rand.NewPCG(3, 3))
	for range 20_000 {
		a, b := scramble(r, scraps), scramble(r, scraps)
		var old, now strings.Builder
		for _, p := range Differences(a, b) {
			if p.Op != "added" {
				old.WriteString(p.Text)
			}
			if p.Op != "removed" {
				now.WriteString(p.Text)
			}
		}
		if old.String() != a || now.String() != b {
			t.Fatalf("%q and %q became %q and %q", a, b, old.String(), now.String())
		}
	}
	// A hopeless pair is answered, and soon.
	began := time.Now()
	Differences(strings.Repeat("balo zumi ", 5000), strings.Repeat("fenako tar ", 5000))
	if time.Since(began) > time.Second {
		t.Error("that took", time.Since(began))
	}
}

func TestAMapping(t *testing.T) {
	// A publisher who counts 1:1-2 as one, and 1:7 as 6.
	var b strings.Builder
	b.WriteString("surah,ayah,standard_surah,standard_from,standard_to\n")
	var rows []Row
	for _, k := range quran.keys {
		theirs, to := k, k.Ayah
		if k.Surah == 1 {
			if k.Ayah == 2 {
				continue
			}
			if k.Ayah == 1 {
				to = 2
			} else {
				theirs.Ayah--
			}
		}
		fmt.Fprintf(&b, "%d,%d,%d,%d,%d\n", theirs.Surah, theirs.Ayah, k.Surah, k.Ayah, to)
		rows = append(rows, Row{Key: theirs, To: theirs.Ayah, Text: "text of " + theirs.String(), Line: len(rows) + 2})
	}
	m, err := ReadMapping([]byte(b.String()), quran)
	if err != nil {
		t.Fatal(err)
	}
	out, err := m.Renumber(rows)
	if err != nil {
		t.Fatal(err)
	}
	if out, err = Match(out, quran); err != nil {
		t.Fatal(err)
	}
	if out[0].To != 2 || out[1].Key != (Key{1, 3}) || out[1].Text != "text of 1:2" || out[5].Key != (Key{1, 7}) {
		t.Errorf("%+v", out[:6])
	}
	if _, err := m.Renumber(rows[1:]); err == nil {
		t.Error("an Ayah of the mapping is not in the file")
	}
	if _, err := m.Renumber(append(rows, Row{Key: Key{1, 7}, To: 7})); err == nil {
		t.Error("the mapping does not know an Ayah of the file")
	}
	for name, change := range map[string]func(string) string{
		"one of ours is missing": func(s string) string { return strings.Replace(s, "2,5,2,5,5\n", "", 1) },
		"one of ours twice":      func(s string) string { return strings.Replace(s, "2,5,2,5,5\n", "2,5,2,5,6\n", 1) },
		"two for one of ours":    func(s string) string { return strings.Replace(s, "2,5,2,5,5\n", "2,5,2,5,5\n2,287,2,5,5\n", 1) },
		"theirs twice":           func(s string) string { return strings.Replace(s, "2,5,2,5,5\n", "2,4,2,5,5\n", 1) },
		"another header":         func(s string) string { return "a" + s },
	} {
		if _, err := ReadMapping([]byte(change(b.String())), quran); err == nil {
			t.Errorf("%s is taken", name)
		}
	}
}

func TestDigits(t *testing.T) {
	for r := rune(0); r <= unicode.MaxRune; r++ {
		if d := digit(r); (d >= 0) != (unicode.Is(unicode.Nd, r) || strings.ContainsRune("⁰¹²³⁴⁵⁶⁷⁸⁹", r)) || d > 9 {
			t.Fatalf("U+%04X is %d", r, d)
		}
	}
	for s, want := range map[string]int{"12": 12, "۱۲": 12, "১২": 12, "１２": 12, "٣": 3, "¹²": 12, "९": 9, "": -1, "1a": -1} {
		if got := number(s); got != want {
			t.Errorf("%q is %d, want %d", s, got, want)
		}
	}
}
