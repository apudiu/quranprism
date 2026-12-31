package texts

import (
	"cmp"
	"math"
	"slices"
)

// SurahLength is how long a Surah is beside its Arabic, for whoever compares it (S81).
type SurahLength struct {
	Surah     int16
	Ayahs     int16
	Segments  int
	Letters   int
	Expected  int // from the Arabic, as the whole of this text is long
	StandsOut bool
	Odd       []int16 // the Ayahs that stand out most, in their order
}

// From when on a length is worth a look. These only point a person somewhere: they ask
// nothing and stop nothing.
const (
	surahOff  = 1.25 // times shorter or longer
	ayahOff   = 2.0
	ayahOver  = 40 // letters
	surahOver = 100
	maxOdd    = 10
)

// Lengths measures the segments of a whole text.
func Lengths(segments []Segment, q *Quran) []SurahLength {
	arabic := func(s Segment) (n int) {
		for a := s.From; a <= s.To; a++ {
			n += letters(q.arabic[Key{s.Surah, a}])
		}
		return n
	}
	theirs, ours := 0, 0
	for _, s := range segments {
		theirs += letters(s.Raw)
		ours += arabic(s)
	}
	scale := float64(max(1, theirs)) / float64(max(1, ours))
	off := func(letters int, expected float64) float64 {
		return math.Abs(math.Log((float64(letters) + 1) / (expected + 1)))
	}
	type odd struct {
		ayah int16
		by   float64
	}
	var out []SurahLength
	var odds []odd
	expected := 0.0
	end := func() {
		if len(out) == 0 {
			return
		}
		l := &out[len(out)-1]
		l.Expected = int(math.Round(expected))
		l.StandsOut = max(l.Letters, l.Expected) >= surahOver && off(l.Letters, expected) > math.Log(surahOff)
		slices.SortStableFunc(odds, func(a, b odd) int { return cmp.Compare(b.by, a.by) })
		l.Odd = []int16{}
		for _, o := range odds[:min(maxOdd, len(odds))] {
			l.Odd = append(l.Odd, o.ayah)
		}
		slices.Sort(l.Odd)
		odds, expected = nil, 0
	}
	for _, s := range segments {
		if len(out) == 0 || out[len(out)-1].Surah != s.Surah {
			end()
			out = append(out, SurahLength{Surah: s.Surah, Ayahs: q.length[s.Surah]})
		}
		l := &out[len(out)-1]
		n, e := letters(s.Raw), float64(arabic(s))*scale
		l.Segments++
		l.Letters += n
		expected += e
		if by := off(n, e); max(float64(n), e) >= ayahOver && by > math.Log(ayahOff) {
			odds = append(odds, odd{s.From, by})
		}
	}
	end()
	return out
}

// Length is how many Ayahs a Surah has, or 0.
func (q *Quran) Length(surah int16) int16 {
	if surah < 1 || surah > 114 {
		return 0
	}
	return q.length[surah]
}
