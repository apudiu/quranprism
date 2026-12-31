package content

import (
	"bytes"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/user"
)

// The two files under data/ are byte for byte what tanzil.net gave us. Nobody edits them
// (CMP-6), and no letter of the Quran is written in this package: all of it comes from there.
//
//go:embed data/quran-uthmani.txt data/quran-data.xml names/surah-names.json
var files embed.FS

const (
	// Version is the release of the Tanzil Uthmani text that is pinned (CON-4).
	Version = "1.1"

	// linesSHA256 is over the 6,236 lines `surah|ayah|text`, each with its line end and with the
	// Bismillah still in front (ADR 0002). Not over the file: its notice has the current year in it.
	linesSHA256 = "9cf746b2c7501b4497d5db95589b99feab1e641a04bf1856c55a74cba39ecbf3"
	// dataFileSHA256 is over the whole data file.
	dataFileSHA256 = "8867c1d88191472adec9db694b3cd9f135b1a2ef580574d32cf888dcb22c5c7a"

	surahCount = 114
	ayahCount  = 6236

	bismillahWords = 4
	sajdahSign     = "\u06e9" // ARABIC PLACE OF SAJDAH
)

// key is the address of an Ayah.
type key struct{ surah, ayah int16 }

func (k key) String() string { return fmt.Sprintf("%d:%d", k.surah, k.ayah) }

// rows are the tables of this module but the one of the source.
type rows struct {
	surahs   []sqlcdb.Surah
	ayahs    []sqlcdb.Ayah
	meanings []sqlcdb.SurahMeaning
	sajdahs  []sqlcdb.SajdahNote
}

// pinned is what the files say, in the shape of the tables.
type pinned struct {
	rows
	source sqlcdb.ArabicSource // without what the check writes there
	at     map[key]sqlcdb.Ayah
	sajdah map[key]bool
}

// load reads the files once and refuses them unless everything fits.
var load = sync.OnceValues(func() (*pinned, error) {
	var raw [3][]byte
	for i, name := range []string{"data/quran-uthmani.txt", "data/quran-data.xml", "names/surah-names.json"} {
		var err error
		if raw[i], err = files.ReadFile(name); err != nil {
			return nil, fmt.Errorf("content: %w", err)
		}
	}
	p, err := parse(raw[0], raw[1], raw[2])
	if err != nil {
		return nil, fmt.Errorf("content: the files of this program are not the pinned ones: %w", err)
	}
	return p, nil
})

// dataFile is the part of quran-data.xml that we use.
type dataFile struct {
	Surahs []struct {
		Index int16  `xml:"index,attr"`
		Ayahs int16  `xml:"ayas,attr"`
		Name  string `xml:"name,attr"`
		Type  string `xml:"type,attr"`
		Order int16  `xml:"order,attr"`
	} `xml:"suras>sura"`
	Juz      []start `xml:"juzs>juz"`
	Quarters []start `xml:"hizbs>quarter"`
	Sajdahs  []start `xml:"sajdas>sajda"`
}

// start is where a part begins.
type start struct {
	Index int16 `xml:"index,attr"`
	Surah int16 `xml:"sura,attr"`
	Ayah  int16 `xml:"aya,attr"`
}

func parse(text, data, names []byte) (*pinned, error) {
	if got := hexSHA256(data); got != dataFileSHA256 {
		return nil, fmt.Errorf("the data file has the checksum %s", got)
	}
	lines, notice := splitNotice(text)
	if got := hexSHA256(lines); got != linesSHA256 {
		return nil, fmt.Errorf("the text has the checksum %s", got)
	}
	var d dataFile
	if err := xml.Unmarshal(data, &d); err != nil {
		return nil, fmt.Errorf("data file: %w", err)
	}

	p := &pinned{at: map[key]sqlcdb.Ayah{}, sajdah: map[key]bool{}}
	var err error
	if p.ayahs, err = readAyahs(lines, d); err != nil {
		return nil, err
	}
	if p.surahs, p.meanings, err = readSurahs(d, names); err != nil {
		return nil, err
	}
	if err := p.splitBismillah(); err != nil {
		return nil, err
	}
	if p.sajdahs, err = sajdahs(d, p.ayahs); err != nil {
		return nil, err
	}
	for i := range p.ayahs {
		a := &p.ayahs[i]
		a.Sha256 = hexSHA256([]byte(a.Text))
		p.at[key{a.SurahID, a.Number}] = *a
	}
	for _, n := range p.sajdahs {
		p.sajdah[key{n.SurahID, n.AyahNumber}] = true
	}
	p.source = sqlcdb.ArabicSource{
		Version: Version, Name: "Tanzil Quran Text (Uthmani)", Url: "https://tanzil.net",
		License: "Creative Commons Attribution 3.0", Notice: notice,
		LinesSha256: linesSHA256, DataFileSha256: dataFileSHA256, WordsSha256: p.wordsSHA256(),
	}
	return p, nil
}

// splitNotice takes the lines of the Ayahs from the notice below them.
func splitNotice(text []byte) (lines []byte, notice string) {
	i := bytes.Index(text, []byte("\n\n"))
	if i < 0 {
		return text, ""
	}
	return text[:i+1], strings.TrimSpace(string(text[i:]))
}

func readAyahs(lines []byte, d dataFile) ([]sqlcdb.Ayah, error) {
	juz, quarters := starts(d.Juz), starts(d.Quarters)
	if len(juz) != 30 || len(quarters) != 240 {
		return nil, fmt.Errorf("%d Juz and %d quarters", len(juz), len(quarters))
	}
	var out []sqlcdb.Ayah
	var inJuz, inQuarter int16
	for line := range strings.Lines(string(lines)) {
		parts := strings.SplitN(strings.TrimSuffix(line, "\n"), "|", 3)
		if len(parts) != 3 {
			return nil, fmt.Errorf("line %d has %d parts", len(out)+1, len(parts))
		}
		surah, err1 := strconv.ParseInt(parts[0], 10, 16)
		number, err2 := strconv.ParseInt(parts[1], 10, 16)
		if err := errors.Join(err1, err2); err != nil {
			return nil, err
		}
		k := key{int16(surah), int16(number)}
		if n, ok := juz[k]; ok {
			inJuz = n
		}
		if n, ok := quarters[k]; ok {
			inQuarter = n
		}
		a := sqlcdb.Ayah{
			SurahID: k.surah, Number: k.ayah, Ordinal: int16(len(out) + 1), Text: parts[2],
			Juz: inJuz, Hizb: (inQuarter + 3) / 4, HizbQuarter: inQuarter,
		}
		// The file says both, and one follows from the other: a Juz is two Hizb.
		if a.Juz != (a.Hizb+1)/2 {
			return nil, fmt.Errorf("%s: Juz %d and Hizb %d", k, a.Juz, a.Hizb)
		}
		out = append(out, a)
	}
	if len(out) != ayahCount {
		return nil, fmt.Errorf("%d Ayahs", len(out))
	}
	return out, nil
}

func starts(list []start) map[key]int16 {
	out := make(map[key]int16, len(list))
	for _, s := range list {
		out[key{s.Surah, s.Ayah}] = s.Index
	}
	return out
}

func readSurahs(d dataFile, names []byte) ([]sqlcdb.Surah, []sqlcdb.SurahMeaning, error) {
	var ours struct {
		Reviewed map[string]bool `json:"reviewed"`
		Surahs   []struct {
			ID       int16             `json:"id"`
			Name     string            `json:"name"`
			Meanings map[string]string `json:"meanings"`
		} `json:"surahs"`
	}
	if err := json.Unmarshal(names, &ours); err != nil {
		return nil, nil, fmt.Errorf("names: %w", err)
	}
	if len(d.Surahs) != surahCount || len(ours.Surahs) != surahCount {
		return nil, nil, fmt.Errorf("%d Surahs and %d names", len(d.Surahs), len(ours.Surahs))
	}
	places := map[string]string{"Meccan": "makkah", "Medinan": "madinah"}
	var surahs []sqlcdb.Surah
	var meanings []sqlcdb.SurahMeaning
	for i, s := range d.Surahs {
		n := ours.Surahs[i]
		place, known := places[s.Type]
		if s.Index != int16(i+1) || n.ID != s.Index || n.Name == "" || !known {
			return nil, nil, fmt.Errorf("Surah %d does not fit: %+v %+v", i+1, s, n)
		}
		surahs = append(surahs, sqlcdb.Surah{
			ID: s.Index, NameArabic: s.Name, Name: n.Name,
			RevelationPlace: place, RevelationOrder: s.Order, AyahCount: s.Ayahs,
		})
		for _, language := range user.UILanguages {
			reviewed, listed := ours.Reviewed[string(language)]
			if n.Meanings[string(language)] == "" || !listed {
				return nil, nil, fmt.Errorf("Surah %d has no meaning in %s", s.Index, language)
			}
			meanings = append(meanings, sqlcdb.SurahMeaning{
				SurahID: s.Index, Language: string(language), Meaning: n.Meanings[string(language)], Reviewed: reviewed,
			})
		}
	}
	return surahs, meanings, nil
}

// splitBismillah takes the Bismillah from the front of the first Ayah of each Surah that has
// one, and keeps it as that Surah has it (CON-5). It cuts and never writes: Bismillah, blank
// and the rest are the line again, which the check counts on.
func (p *pinned) splitBismillah() error {
	first := p.ayahs[0].Text // 1:1 is the Bismillah
	if words := strings.Split(first, " "); len(words) != bismillahWords {
		return fmt.Errorf("1:1 has %d words", len(words))
	}
	i := 0
	for s := range p.surahs {
		surah := &p.surahs[s]
		a := &p.ayahs[i]
		if a.SurahID != surah.ID || a.Number != 1 {
			return fmt.Errorf("Surah %d begins with %d:%d", surah.ID, a.SurahID, a.Number)
		}
		begins := letters(a.Text) == letters(first) || strings.HasPrefix(letters(a.Text), letters(first)+" ")
		if begins == (surah.ID == 9) {
			return fmt.Errorf("Surah %d: a Bismillah in front is %v", surah.ID, begins)
		}
		if surah.ID != 1 && surah.ID != 9 {
			words := strings.SplitN(a.Text, " ", bismillahWords+1)
			if len(words) != bismillahWords+1 {
				return fmt.Errorf("Surah %d has nothing after the Bismillah", surah.ID)
			}
			b := strings.Join(words[:bismillahWords], " ")
			surah.Bismillah, a.Text = &b, words[bismillahWords]
		}
		i += int(surah.AyahCount)
		if i > len(p.ayahs) || p.ayahs[i-1].SurahID != surah.ID || p.ayahs[i-1].Number != surah.AyahCount {
			return fmt.Errorf("Surah %d has not %d Ayahs", surah.ID, surah.AyahCount)
		}
	}
	if i != len(p.ayahs) {
		return fmt.Errorf("%d Ayahs in the Surahs, %d in the text", i, len(p.ayahs))
	}
	return nil
}

// letters is a text without its marks. Only for finding the Bismillah, whose marks differ
// before Surahs 95 and 97.
func letters(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Mn, r) {
			return -1
		}
		return r
	}, s)
}

// notCountedBy says which schools do not count a sajdah, as our source reports it:
// https://www.islamweb.net/en/fatwa/87125 (docs/research/translation-sources.md). It says
// nothing of the Hanbali school. No scholar has confirmed it yet (OQ-11), so every note is
// marked as not reviewed. These are facts about differences; the app gives no ruling (CON-6).
var notCountedBy = map[key][]string{
	{22, 77}: {"hanafi", "maliki"},
	{38, 24}: {"shafii"},
	{53, 62}: {"maliki"},
	{84, 21}: {"maliki"},
	{96, 19}: {"maliki"},
}

// sajdahs are the Ayahs that the data file lists. They have to be those with the sign in the
// text. What the file calls obligatory or recommended is a ruling and is left out.
func sajdahs(d dataFile, ayahs []sqlcdb.Ayah) ([]sqlcdb.SajdahNote, error) {
	listed := starts(d.Sajdahs)
	var out []sqlcdb.SajdahNote
	for _, a := range ayahs {
		k := key{a.SurahID, a.Number}
		_, ok := listed[k]
		if ok != strings.Contains(a.Text, sajdahSign) {
			return nil, fmt.Errorf("%s: a sajdah in the text or in the data file, not in both", k)
		}
		if ok {
			schools := append([]string{}, notCountedBy[k]...)
			out = append(out, sqlcdb.SajdahNote{SurahID: k.surah, AyahNumber: k.ayah, NotCountedBy: schools})
		}
	}
	if len(out) != 15 {
		return nil, fmt.Errorf("%d sajdah Ayahs", len(out))
	}
	for k := range notCountedBy {
		if !slices.ContainsFunc(out, func(n sqlcdb.SajdahNote) bool { return key{n.SurahID, n.AyahNumber} == k }) {
			return nil, fmt.Errorf("%s has schools and no sajdah", k)
		}
	}
	return out, nil
}

// rebuiltSHA256 writes the lines of Tanzil again from the parts, and gives their checksum.
func rebuiltSHA256(surahs []sqlcdb.Surah, ayahs []sqlcdb.Ayah) string {
	bismillah := make(map[int16]string, len(surahs))
	for _, s := range surahs {
		if s.Bismillah != nil {
			bismillah[s.ID] = *s.Bismillah + " "
		}
	}
	h := sha256.New()
	for _, a := range ayahs {
		front := ""
		if a.Number == 1 {
			front = bismillah[a.SurahID]
		}
		_, _ = fmt.Fprintf(h, "%d|%d|%s%s\n", a.SurahID, a.Number, front, a.Text)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// wordsSHA256 is over what is ours and not Tanzil's: names in Latin letters, meanings, and the
// notes on sajdah. Its form is fixed, so that two releases of this program agree on it.
func (r rows) wordsSHA256() string {
	var lines []string
	for _, s := range r.surahs {
		lines = append(lines, fmt.Sprintf("name|%d|%s", s.ID, s.Name))
	}
	for _, m := range r.meanings {
		lines = append(lines, fmt.Sprintf("meaning|%d|%s|%s|%t", m.SurahID, m.Language, m.Meaning, m.Reviewed))
	}
	for _, n := range r.sajdahs {
		lines = append(lines, fmt.Sprintf("sajdah|%d|%d|%s|%t", n.SurahID, n.AyahNumber, strings.Join(n.NotCountedBy, ","), n.Reviewed))
	}
	slices.Sort(lines)
	return hexSHA256([]byte(strings.Join(lines, "\n")))
}

func hexSHA256(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// PinnedAyah is an Ayah as the files of this program have it.
type PinnedAyah struct {
	Surah, Number int16
	Text          string
}

// Pinned are all Ayahs in their order, for whoever has to match something with them. It asks
// no database, and what comes out of it is not for listeners: that is the Service.
func Pinned() ([]PinnedAyah, error) {
	p, err := load()
	if err != nil {
		return nil, err
	}
	out := make([]PinnedAyah, len(p.ayahs))
	for i, a := range p.ayahs {
		out[i] = PinnedAyah{a.SurahID, a.Number, a.Text}
	}
	return out, nil
}
