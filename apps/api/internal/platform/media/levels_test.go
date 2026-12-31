package media

import (
	"encoding/binary"
	"math"
	"testing"
)

// steady feeds a level (dBFS) for each 10 ms, at 1 kHz with one channel.
func steady(t *testing.T, db ...float64) *levels {
	t.Helper()
	l := newLevels(1000, 1, math.MaxInt64)
	for _, x := range db {
		for range 10 {
			if _, err := l.Write(binary.LittleEndian.AppendUint32(nil, math.Float32bits(float32(math.Pow(10, x/20))))); err != nil {
				t.Fatal(err)
			}
		}
	}
	return l
}

func times(n int, db float64) []float64 {
	s := make([]float64, n)
	for i := range s {
		s[i] = db
	}
	return s
}

func TestSound(t *testing.T) {
	voice := times(100, -20)
	for name, c := range map[string]struct {
		level []float64
		want  sound
	}{
		"stops in the middle of a word": {voice, sound{to: 1000, stops: true}},
		"stops in a soft part of it":    {append(voice, times(10, -30)...), sound{to: 1100, stops: true}},
		"fades":                         {append(voice, -28, -36, -40, -44, -49), sound{to: 1050}},
		"room noise is a pause":         {append(append(times(30, -52), voice...), times(20, -52)...), sound{from: 300, to: 1300}},
		"the longest pause counts":      {append(append(append(append(voice, times(70, -90)...), -20), times(30, -90)...), -20, -36, -40, -44, -49), sound{to: 2060, pause: 700}},
	} {
		if got, ok := steady(t, c.level...).sound(); !ok || got != c.want {
			t.Errorf("%s: %+v, want %+v", name, got, c.want)
		}
	}
	if got, ok := steady(t, times(50, -75)...).sound(); ok {
		t.Errorf("silence: %+v", got)
	}
	if got, ok := steady(t).sound(); ok {
		t.Errorf("nothing: %+v", got)
	}
}
