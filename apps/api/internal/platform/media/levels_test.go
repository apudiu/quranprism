package media

import (
	"encoding/binary"
	"math"
	"slices"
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

func concat(parts ...[]float64) []float64 { return slices.Concat(parts...) }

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
		"the longest pause counts":      {concat(voice, times(70, -90), times(5, -20), times(30, -90), []float64{-20, -36, -40, -44, -49}), sound{to: 2100, pause: 700}},
		"a click is no voice":           {concat(voice, times(70, -90), times(2, -20), times(30, -90), voice), sound{to: 3020, pause: 1020, stops: true}},
		"nor is one at the end":         {concat(voice, times(70, -90), times(2, -20), times(30, -90)), sound{to: 1000}},
		"a noisy pause":                 {concat(voice, times(200, -42), voice, times(10, -60)), sound{to: 4000, stops: false, unclear: true}},
		"noise at the edge":             {concat(voice, slices.Repeat([]float64{-49, -49, -51}, 50), voice, times(10, -60)), sound{to: 3500, pause: 10, unclear: true}},
		"a breath in a pause":           {concat(voice, times(30, -60), times(30, -40), times(30, -60), voice, times(10, -60)), sound{to: 2900, pause: 300}},
		"a noisy end":                   {concat(voice, times(200, -42)), sound{to: 3000, unclear: true}},
		"a soft word":                   {concat(voice, times(60, -42), voice, []float64{-36, -44, -49}), sound{to: 2630}},
		"it dies away for long":         {concat(voice, times(20, -36), times(20, -46), times(100, -80)), sound{to: 1400}},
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

func TestNoise(t *testing.T) {
	for name, c := range map[string]struct {
		level []float64
		want  float64
	}{
		"a room":          {concat(times(80, -20), times(20, -52)), -52},
		"digital silence": {concat(times(80, -20), times(20, math.Inf(-1))), -120},
		"no pause":        {times(100, -20), -20},
	} {
		if got := steady(t, c.level...).noise(); got != c.want {
			t.Errorf("%s: %v, want %v", name, got, c.want)
		}
	}
}

// A voice on one side only is a voice.
func TestEitherSideCounts(t *testing.T) {
	for side := range 2 {
		l := newLevels(1000, 2, math.MaxInt64)
		for i := range 2000 {
			x := float32(0)
			if i%2 == side && i < 1000 {
				x = 0.1
			}
			if _, err := l.Write(binary.LittleEndian.AppendUint32(nil, math.Float32bits(x))); err != nil {
				t.Fatal(err)
			}
		}
		if s, ok := l.sound(); !ok || s.to != 500 {
			t.Errorf("side %d: %+v, %v", side, s, ok)
		}
	}
}
