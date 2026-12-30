package content

import (
	"bytes"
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
		if !strings.Contains(p.notice, needed) {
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
	if len(got) != 15 || !slices.Equal(got[key{22, 77}], []string{"hanafi", "maliki"}) || !slices.Equal(got[key{38, 24}], []string{"shafii"}) {
		t.Errorf("%v", got)
	}
	if schools, ok := got[key{32, 15}]; !ok || schools == nil || len(schools) != 0 {
		t.Errorf("32:15: %v, %v", schools, ok)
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

// Each of these has to be seen twice: by the checksum over all lines, and by the comparison
// that says where to look.
func TestTheCheckSeesEveryChange(t *testing.T) {
	p := pinnedText(t)
	if found := p.check(stored{p.surahs, p.ayahs}); len(found) != 0 {
		t.Fatalf("nothing was changed: %v", found)
	}
	in := func(surah, number int16) int {
		return slices.IndexFunc(p.ayahs, func(a sqlcdb.Ayah) bool { return a.SurahID == surah && a.Number == number })
	}
	i, j := in(2, 255), in(36, 1)
	for name, tc := range map[string]struct {
		change func(*stored)
		where  string
	}{
		"one letter": {func(s *stored) {
			r := []rune(s.ayahs[i].Text)
			r[0]++
			s.ayahs[i].Text = string(r)
		}, "2:255"},
		"one letter, with a fitting fingerprint": {func(s *stored) {
			r := []rune(s.ayahs[i].Text)
			r[0]++
			s.ayahs[i].Text = string(r)
			s.ayahs[i].Sha256 = hexSHA256([]byte(s.ayahs[i].Text))
		}, "2:255"},
		"two Ayahs exchanged": {func(s *stored) {
			s.ayahs[i].Text, s.ayahs[j].Text = s.ayahs[j].Text, s.ayahs[i].Text
			s.ayahs[i].Sha256, s.ayahs[j].Sha256 = s.ayahs[j].Sha256, s.ayahs[i].Sha256
		}, "36:1"},
		"one missing": {func(s *stored) { s.ayahs = slices.Delete(s.ayahs, i, i+1) }, "2:255 is missing"},
		"the Bismillah of 95 as the others have it": {func(s *stored) { s.surahs[94].Bismillah = &p.ayahs[0].Text }, "Surah 95"},
		"a Bismillah before 9":                      {func(s *stored) { s.surahs[8].Bismillah = &p.ayahs[0].Text }, "Surah 9"},
	} {
		st := stored{slices.Clone(p.surahs), slices.Clone(p.ayahs)}
		tc.change(&st)
		if rebuiltSHA256(st.surahs, st.ayahs) == linesSHA256 {
			t.Errorf("%s: the checksum is still the pinned one", name)
		}
		if found := p.check(st); !slices.Contains(found, tc.where) || !strings.HasPrefix(found[0], "the text has the checksum") {
			t.Errorf("%s: found %v, want the checksum and %q", name, found, tc.where)
		}
	}
}
