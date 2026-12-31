package content

import (
	"bytes"
	"reflect"
	"slices"
	"strings"
	"testing"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
)

func pinnedText(t *testing.T) *pinned {
	t.Helper()
	p, err := load()
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestThePinnedFiles(t *testing.T) {
	p := pinnedText(t)
	if len(p.surahs) != 114 || len(p.ayahs) != 6236 || len(p.meanings) != 114*5 || len(p.sajdahs) != 15 {
		t.Fatalf("%d Surahs, %d Ayahs, %d meanings, %d sajdahs", len(p.surahs), len(p.ayahs), len(p.meanings), len(p.sajdahs))
	}
	if got := rebuiltSHA256(p.surahs, p.ayahs); got != linesSHA256 {
		t.Errorf("put together again, the text has the checksum %s", got)
	}
	for _, needed := range []string{"Tanzil Project", "CHANGING IT IS NOT ALLOWED", "tanzil.net", "Version 1.1"} {
		if !strings.Contains(p.source.Notice, needed) {
			t.Errorf("the notice has no %q", needed)
		}
	}
	for _, m := range p.meanings {
		if m.Reviewed {
			t.Errorf("Surah %d, %s: nobody has reviewed the meanings yet", m.SurahID, m.Language)
		}
	}
}

// CON-5, CMP-11: 1 has it as Ayah 1, 9 has none, and each keeps its own way of writing it.
func TestBismillah(t *testing.T) {
	p := pinnedText(t)
	first := p.ayahs[0].Text
	var without, different []int16
	for _, s := range p.surahs {
		switch {
		case s.Bismillah == nil:
			without = append(without, s.ID)
		case *s.Bismillah != first:
			different = append(different, s.ID)
			if letters(*s.Bismillah) != letters(first) {
				t.Errorf("Surah %d: more than the marks differ", s.ID)
			}
		}
	}
	if !slices.Equal(without, []int16{1, 9}) || !slices.Equal(different, []int16{95, 97}) {
		t.Errorf("without: %v, written differently: %v", without, different)
	}
	for _, a := range p.ayahs[1:] {
		if a.Number == 1 && strings.HasPrefix(letters(a.Text), letters(first)) {
			t.Errorf("%d:1 still has the Bismillah", a.SurahID)
		}
	}
}

func TestJuzAndHizb(t *testing.T) {
	p := pinnedText(t)
	at := map[key]sqlcdb.Ayah{}
	for _, a := range p.ayahs {
		at[key{a.SurahID, a.Number}] = a
	}
	for k, want := range map[key][3]int16{
		{1, 1}: {1, 1, 1}, {2, 25}: {1, 1, 1}, {2, 26}: {1, 1, 2}, {2, 141}: {1, 2, 8}, {2, 142}: {2, 3, 9},
		{77, 50}: {29, 58, 232}, {78, 1}: {30, 59, 233}, {114, 6}: {30, 60, 240},
	} {
		if a := at[k]; [3]int16{a.Juz, a.Hizb, a.HizbQuarter} != want {
			t.Errorf("%s: Juz %d, Hizb %d, quarter %d, want %v", k, a.Juz, a.Hizb, a.HizbQuarter, want)
		}
	}
}

// CON-6. What the notes say has to be in the source they cite.
func TestSajdahs(t *testing.T) {
	got := map[key][]string{}
	for _, n := range pinnedText(t).sajdahs {
		if n.Reviewed {
			t.Errorf("%d:%d: no scholar has confirmed the notes yet (OQ-11)", n.SurahID, n.AyahNumber)
		}
		got[key{n.SurahID, n.AyahNumber}] = n.NotCountedBy
	}
	want := map[key][]string{
		{7, 206}: {}, {13, 15}: {}, {16, 50}: {}, {17, 109}: {}, {19, 58}: {}, {22, 18}: {},
		{22, 77}: {"hanafi", "maliki"},
		{25, 60}: {}, {27, 26}: {}, {32, 15}: {},
		{38, 24}: {"shafii"},
		{41, 38}: {},
		{53, 62}: {"maliki"}, {84, 21}: {"maliki"}, {96, 19}: {"maliki"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%v, want %v", got, want)
	}
}

// One changed byte anywhere is not taken.
func TestOtherFilesAreRefused(t *testing.T) {
	read := func(name string) []byte {
		b, err := files.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	text, data, names := read("data/quran-uthmani.txt"), read("data/quran-data.xml"), read("names/surah-names.json")
	mark := bytes.Index(text, []byte("\u064e")) // the first fatha
	last := bytes.LastIndex(text, []byte("114|6|"))
	for name, in := range map[string][3][]byte{
		"a mark is missing":     {slices.Concat(text[:mark], text[mark+2:]), data, names},
		"an Ayah is missing":    {slices.Concat(text[:last], []byte("\n"), text[last:]), data, names},
		"another data file":     {text, bytes.Replace(data, []byte(`order="5"`), []byte(`order="6"`), 1), names},
		"a meaning is missing":  {text, data, bytes.Replace(names, []byte(`"The Cow"`), []byte(`""`), 1)},
		"a language is missing": {text, data, bytes.Replace(names, []byte(`"bn": false`), []byte(`"xx": false`), 1)},
	} {
		if _, err := parse(in[0], in[1], in[2]); err == nil {
			t.Errorf("%s: taken", name)
		}
	}
	// Next year the notice names another year. That is still the pinned text.
	if _, err := parse(bytes.Replace(text, []byte("2007-2026"), []byte("2007-2027"), 1), data, names); err != nil {
		t.Errorf("another year in the notice: %v", err)
	}
}

// copied is the pinned text as the tables would have it, to be changed at will.
func (p *pinned) copied() rows {
	st := rows{slices.Clone(p.surahs), slices.Clone(p.ayahs), slices.Clone(p.meanings), slices.Clone(p.sajdahs)}
	for i := range st.sajdahs {
		st.sajdahs[i].NotCountedBy = slices.Clone(st.sajdahs[i].NotCountedBy)
	}
	return st
}

// Each of these has to be seen twice: by the checksum over all lines, and by the comparison
// that says where to look.
func TestTheCheckSeesEveryChangeOfTheText(t *testing.T) {
	p := pinnedText(t)
	if found := p.check(p.source, p.copied()); len(found) != 0 {
		t.Fatalf("nothing was changed: %v", found)
	}
	in := func(surah, number int16) int {
		return slices.IndexFunc(p.ayahs, func(a sqlcdb.Ayah) bool { return a.SurahID == surah && a.Number == number })
	}
	i, j := in(2, 255), in(36, 1)
	for name, tc := range map[string]struct {
		change func(*rows)
		where  string
	}{
		"one letter": {func(s *rows) {
			r := []rune(s.ayahs[i].Text)
			r[0]++
			s.ayahs[i].Text = string(r)
		}, "2:255"},
		"one letter, with a fitting fingerprint": {func(s *rows) {
			r := []rune(s.ayahs[i].Text)
			r[0]++
			s.ayahs[i].Text = string(r)
			s.ayahs[i].Sha256 = hexSHA256([]byte(s.ayahs[i].Text))
		}, "2:255"},
		"two Ayahs exchanged": {func(s *rows) {
			s.ayahs[i].Text, s.ayahs[j].Text = s.ayahs[j].Text, s.ayahs[i].Text
			s.ayahs[i].Sha256, s.ayahs[j].Sha256 = s.ayahs[j].Sha256, s.ayahs[i].Sha256
		}, "36:1"},
		"one missing": {func(s *rows) { s.ayahs = slices.Delete(s.ayahs, i, i+1) }, "2:255 is missing"},
		"the Bismillah of 95 as the others have it": {func(s *rows) { s.surahs[94].Bismillah = &p.ayahs[0].Text }, "Surah 95"},
		"a Bismillah before 9":                      {func(s *rows) { s.surahs[8].Bismillah = &p.ayahs[0].Text }, "Surah 9"},
	} {
		st := p.copied()
		tc.change(&st)
		if rebuiltSHA256(st.surahs, st.ayahs) == linesSHA256 {
			t.Errorf("%s: the checksum is still the pinned one", name)
		}
		if found := p.check(p.source, st); !slices.Contains(found, tc.where) || !strings.HasPrefix(found[0], "the text has the checksum") {
			t.Errorf("%s: found %v, want the checksum and %q", name, found, tc.where)
		}
	}
}

// spoil changes one column of a row.
func spoil(t *testing.T, column reflect.Value) {
	t.Helper()
	switch v := column.Addr().Interface().(type) {
	case *string:
		*v += "x"
	case **string:
		other := "x"
		*v = &other
	case *int16:
		*v++
	case *bool:
		*v = !*v
	case *[]string:
		*v = append(*v, "hanbali")
	default:
		t.Fatalf("a column of type %s", column.Type())
	}
}

// Every column of every table counts, and so does a row too many or too few.
func TestTheCheckSeesEveryColumnAndRow(t *testing.T) {
	p := pinnedText(t)
	sees := func(what string, change func(*sqlcdb.ArabicSource, *rows)) {
		t.Helper()
		source, st := p.source, p.copied()
		change(&source, &st)
		if len(p.check(source, st)) == 0 {
			t.Errorf("%s: not seen", what)
		}
	}
	written := []string{"IngestedAt", "RefusedSince", "Findings", "CheckedAt", "OverdueSince"} // while it runs
	for i := range reflect.TypeFor[sqlcdb.ArabicSource]().NumField() {
		if name := reflect.TypeFor[sqlcdb.ArabicSource]().Field(i).Name; !slices.Contains(written, name) {
			sees("source "+name, func(s *sqlcdb.ArabicSource, _ *rows) { spoil(t, reflect.ValueOf(s).Elem().Field(i)) })
		}
	}
	for table := range reflect.TypeFor[rows]().NumField() {
		of := func(st *rows) reflect.Value { // the slice of that table
			return []reflect.Value{
				reflect.ValueOf(&st.surahs), reflect.ValueOf(&st.ayahs), reflect.ValueOf(&st.meanings), reflect.ValueOf(&st.sajdahs),
			}[table].Elem()
		}
		name := reflect.TypeFor[rows]().Field(table).Name
		const row = 5
		for i := range of(&rows{}).Type().Elem().NumField() {
			sees(name+" "+of(&rows{}).Type().Elem().Field(i).Name, func(_ *sqlcdb.ArabicSource, st *rows) { spoil(t, of(st).Index(row).Field(i)) })
		}
		sees(name+" without a row", func(_ *sqlcdb.ArabicSource, st *rows) {
			s := of(st)
			s.Set(reflect.AppendSlice(s.Slice3(0, row, row), s.Slice(row+1, s.Len())))
		})
		sees(name+" with a row too many", func(_ *sqlcdb.ArabicSource, st *rows) {
			s := of(st)
			s.Set(reflect.Append(s, s.Index(row)))
			spoil(t, s.Index(s.Len()-1).Field(0))
			spoil(t, s.Index(s.Len()-1).Field(1))
		})
	}
}

// While a new version is rolled out, the words in the tables may be those of another one.
func TestWordsOfAnotherRelease(t *testing.T) {
	p := pinnedText(t)
	source, st := p.source, p.copied()
	st.meanings[7].Meaning, st.meanings[7].Reviewed = "better", true
	st.sajdahs[3].Reviewed = true
	source.WordsSha256 = st.wordsSHA256()
	if found := p.check(source, st); len(found) != 0 {
		t.Errorf("as another release ingested them: %v", found)
	}
	st.meanings[8].Meaning = "changed later"
	if found := p.check(source, st); len(found) != 1 {
		t.Errorf("changed after that: %v", found)
	}
}

// Meanings are easily exchanged, and no program sees that the sun is now called the night.
// Whoever changes this file reads the changed lines, has a speaker look at them, and then
// puts the new checksum here.
func TestTheNamesAreThoseThatWereRead(t *testing.T) {
	b, err := files.ReadFile("names/surah-names.json")
	if err != nil {
		t.Fatal(err)
	}
	if got := hexSHA256(b); got != "94e036e0ac2fcb13c686f2284e1a5d2f157bfaeca18e494bf74b7a0f8c8a94a0" {
		t.Errorf("surah-names.json was changed; it has the checksum %s now", got)
	}
}
