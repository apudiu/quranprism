//go:build integration

package media

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/apudiu/quranprism/api/internal/platform/media/mediatest"
)

type tone = mediatest.Tone

func measure(t *testing.T, b []byte) *Audio {
	t.Helper()
	a, err := New().Measure(t.Context(), mediatest.File(t, b))
	if err != nil {
		t.Fatal(err, errors.Unwrap(err))
	}
	return a
}

func near[T int | int64 | float64](t *testing.T, what string, got, want, by T) {
	t.Helper()
	if d := got - want; d > by || d < -by {
		t.Errorf("%s: %v, want %v (±%v)", what, got, want, by)
	}
}

func TestCheck(t *testing.T) {
	version, err := New().Check(t.Context())
	if err != nil || !strings.HasPrefix(version, "ffmpeg version ") {
		t.Errorf("%q, %v", version, err)
	}
	t.Log(version)
	t.Setenv("PATH", t.TempDir())
	if _, err := New().Check(t.Context()); err == nil {
		t.Error("no ffmpeg, and the worker starts")
	}
}

func TestDurationIsThatOfTheSamples(t *testing.T) {
	for _, o := range []tone{
		{MS: 1000}, {MS: 1234}, {MS: 300}, {MS: 61_007}, {MS: 5000, SampleRate: 48000, Stereo: true, Kbps: 192},
		{MS: 2001, SampleRate: 22050, Kbps: 64}, {MS: 3000, Args: []string{"-b:a", "0", "-q:a", "4"}},
	} {
		a := measure(t, o.Bytes(t))
		by := int64(1)
		if o.SampleRate == 22050 {
			by = 25 // some builds of ffmpeg name too little padding when they write such a file
		}
		near(t, "duration", a.DurationMS, int64(o.MS), by)
		channels, rate := 1, 44100
		if o.Stereo {
			channels = 2
		}
		if o.SampleRate > 0 {
			rate = o.SampleRate
		}
		if a.Channels != channels || a.SampleRate != rate {
			t.Errorf("%+v: %+v", o, a)
		}
		if o.Args == nil {
			near(t, "bit rate", a.BitRate, max(o.Kbps, map[bool]int{true: 128}[o.Kbps == 0])*1000, 1500)
		}
		if a.AbruptEnd || a.FullScaleSamples > 0 || a.SilenceInsideMS > 0 {
			t.Errorf("nothing is unusual about it: %+v", a)
		}
	}
	// Without the header of the encoder what it added cannot be told from the rest.
	a := measure(t, tone{MS: 2000, Args: []string{"-write_xing", "0"}}.Bytes(t))
	near(t, "without a header", a.DurationMS, 2040, 40)
}

// The values of EBU R 128: a tone of 1 kHz with a peak of -20 dBFS on both sides has -20 LUFS.
func TestLoudnessIsThatOfR128(t *testing.T) {
	for _, stereo := range []bool{true, false} { // a mono file comes out of both speakers too
		a := measure(t, tone{MS: 10_000, Hz: 1000, DB: -20, Stereo: stereo}.Bytes(t))
		near(t, "loudness", a.LoudnessLUFS, a.TruePeakDB, 0.2)
		near(t, "true peak", a.TruePeakDB, -20, 0.5) // the encoder turns it down a little
	}
}

// The same voice gets the same number, however short the Ayah is.
func TestLoudnessOfShortFiles(t *testing.T) {
	for _, ms := range []int{250, 390, 410, 700, 1000, 2000, 2990, 3010, 6000} {
		for _, silence := range []int{0, 350} {
			a := measure(t, tone{MS: ms, Hz: 1000, DB: -20, StartMS: silence, EndMS: silence, Stops: true}.Bytes(t))
			near(t, "loudness", a.LoudnessLUFS, -20.4, 0.7) // the encoder turns it down by 0.4
			near(t, "true peak", a.TruePeakDB, -20, 1)
		}
	}
}

func TestSilence(t *testing.T) {
	for _, db := range []float64{-6, -17, -30} { // whether loud or quiet
		a := measure(t, tone{MS: 6000, DB: db, StartMS: 700, EndMS: 1300, PauseMS: 2500}.Bytes(t))
		near(t, "duration", a.DurationMS, 8000, 1)
		near(t, "at the start", a.SilenceStartMS, 700, 20)
		near(t, "at the end", a.SilenceEndMS, 1300, 60) // and the last of the fading
		near(t, "inside", a.SilenceInsideMS, 2500, 40)
	}
	near(t, "none", measure(t, tone{}.Bytes(t)).SilenceEndMS, 0, 30)
}

func TestClipping(t *testing.T) {
	for db, want := range map[float64]bool{-17: false, -1.5: false, 6: true} {
		a := measure(t, tone{DB: db}.Bytes(t))
		if got := a.FullScaleSamples > 10_000; got != want || !want && a.FullScaleSamples > 0 {
			t.Errorf("%v dB: %d samples", db, a.FullScaleSamples)
		}
	}
}

func TestAbruptEnd(t *testing.T) {
	whole := tone{MS: 4000, Args: []string{"-write_xing", "0"}}.Bytes(t)
	for name, c := range map[string]struct {
		b    []byte
		want bool
	}{
		"fades":                             {tone{}.Bytes(t), false},
		"fades, then silence":               {tone{EndMS: 500}.Bytes(t), false},
		"fades, quiet":                      {tone{DB: -35}.Bytes(t), false},
		"stops":                             {tone{Stops: true}.Bytes(t), true},
		"stops, quiet":                      {tone{DB: -35, Stops: true}.Bytes(t), true},
		"stops, padded by the encoder":      {tone{Stops: true, Args: []string{"-write_xing", "0"}}.Bytes(t), true},
		"stops, short":                      {tone{MS: 300, Stops: true}.Bytes(t), true},
		"cut in the middle of a frame":      {whole[:len(whole)/2], true},
		"only the last bytes are missing":   {whole[:len(whole)-3], true},
		"stops, and silence was put behind": {tone{Stops: true, EndMS: 500}.Bytes(t), false},
	} {
		if a := measure(t, c.b); a.AbruptEnd != c.want {
			t.Errorf("%s: %+v", name, a)
		}
	}
}

func TestNumbersAreTheSameEachTime(t *testing.T) {
	b := tone{MS: 2345, StartMS: 200, DB: -9, Stereo: true}.Bytes(t)
	first := measure(t, b)
	for range 5 {
		if again := measure(t, b); *again != *first {
			t.Errorf("%+v, and before %+v", again, first)
		}
	}
	path := mediatest.File(t, b)
	if _, err := New().Measure(t.Context(), path); err != nil {
		t.Fatal(err)
	}
	if after, err := os.ReadFile(path); err != nil || !bytes.Equal(after, b) {
		t.Error("the file was changed")
	}
}

func TestRefusals(t *testing.T) {
	good := tone{MS: 3000}.Bytes(t)
	xing := bytes.Index(good, []byte("Info")) + 8
	named := binary.BigEndian.Uint32(good[xing:])
	lying := func(frames uint32) []byte {
		b := slices.Clone(good)
		binary.BigEndian.PutUint32(b[xing:], frames)
		return b
	}
	convert := func(name string, args ...string) []byte {
		to := filepath.Join(t.TempDir(), name)
		mediatest.FFmpeg(t, append(args, to)...)
		b, err := os.ReadFile(to)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	in := mediatest.File(t, good)
	picture := convert("p.mp3", "-i", in, "-f", "lavfi", "-i", "color=red:s=16x16:d=1", "-map", "0", "-map", "1", "-frames:v", "1", "-c:a", "copy", "-c:v", "png", "-disposition:v", "attached_pic")
	random := bytes.Repeat([]byte{0xff, 0xfb, 0x90, 0x00, 0x5a, 0xa5, 0x37}, 5000)
	for name, c := range map[string]struct {
		b    []byte
		want string
	}{
		"nothing":                  {nil, "not_mp3"},
		"a text":                   {[]byte("ffconcat version 1.0\nfile /etc/passwd\n"), "not_mp3"},
		"a playlist":               {[]byte("#EXTM3U\n#EXTINF:1\nhttp://127.0.0.1:1/x.mp3\n"), "not_mp3"},
		"a WAV":                    {convert("a.wav", "-i", in), "not_mp3"},
		"an Ogg":                   {convert("a.opus", "-i", in, "-c:a", "libopus"), "not_mp3"},
		"MP2":                      {convert("a.mp2", "-i", in, "-c:a", "mp2"), "not_mp3"},
		"an M4A":                   {convert("a.m4a", "-i", in), "not_mp3"},
		"one header":               {good[:4], "not_mp3"},
		"a picture":                {picture, "foreign_data"},
		"a large picture":          {append([]byte("ID3\x04\x00\x00\x00\x10\x00\x00"), append(make([]byte, 0x40000), good...)...), "foreign_data"},
		"a program behind it":      {append(slices.Clone(good), "PK\x03\x04 and so on"...), "foreign_data"},
		"another file behind it":   {append(slices.Clone(good), good...), "false_length"},
		"a tag, and a file behind": {append(append(slices.Clone(good), "TAG"...), good...), "false_length"},
		"names more than it has":   {lying(named * 3), "false_length"},
		"names less than it has":   {lying(named / 3), "false_length"},
		"cut off, with its header": {good[:len(good)/2], "false_length"},
		"other sample rate at end": {append(tone{Args: []string{"-write_xing", "0", "-id3v2_version", "0"}}.Bytes(t), tone{SampleRate: 48000, Args: []string{"-write_xing", "0", "-id3v2_version", "0"}}.Bytes(t)...), "foreign_data"},
		"headers with rubbish":     {random, "foreign_data"},
		"silence":                  {tone{DB: -90}.Bytes(t), "no_sound"},
	} {
		var r *Refusal
		if a, err := New().Measure(t.Context(), mediatest.File(t, c.b)); !errors.As(err, &r) || r.Code != c.want {
			t.Errorf("%s: %+v, %v, want %s", name, a, err, c.want)
		}
	}
	// A title and the name of who reads are no reason.
	titled := convert("t.mp3", "-i", in, "-c:a", "copy", "-metadata", "title=Test", "-write_id3v1", "1")
	near(t, "with tags", measure(t, titled).DurationMS, 3000, 1)
}

// program stands in for ffmpeg.
func program(t *testing.T, script string) string {
	t.Helper()
	at := filepath.Join(t.TempDir(), "ffmpeg")
	if err := os.WriteFile(at, []byte("#!/bin/sh\n"+script+"\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	return at
}

func TestAnFFmpegThatMisbehaves(t *testing.T) {
	path := mediatest.File(t, tone{}.Bytes(t))
	var refused *Refusal
	for name, script := range map[string]string{
		"hangs":                       "exec sleep 60",
		"hangs with a child":          "sleep 60 & wait",
		"does not listen to a signal": "trap '' TERM INT; while :; do :; done",
	} {
		begin := time.Now()
		m := &Meter{ffmpeg: program(t, script), ffprobe: "ffprobe", limit: 500 * time.Millisecond}
		if _, err := m.Measure(t.Context(), path); !errors.Is(err, ErrTimeout) || errors.As(err, &refused) {
			t.Errorf("%s: %v", name, err)
		}
		if d := time.Since(begin); d > 5*time.Second {
			t.Errorf("%s: %s", name, d)
		}
	}

	// It talks and talks: neither our memory nor the time is used up.
	m := &Meter{ffmpeg: program(t, "exec cat /dev/zero"), ffprobe: "ffprobe", limit: 20 * time.Second}
	if _, err := m.Measure(t.Context(), path); !errors.As(err, &refused) || refused.Code != "false_length" {
		t.Errorf("endless output: %v", err)
	}

	// Killed from outside, or ended by a limit, says nothing about the file.
	m.ffmpeg = program(t, "kill -9 $$")
	if _, err := m.Measure(t.Context(), path); err == nil || errors.As(err, new(*Refusal)) {
		t.Errorf("killed: %v", err)
	}

	// It can write no file, and knows none of our secrets.
	t.Setenv("JWT_SECRETS", "very-secret")
	to := filepath.Join(t.TempDir(), "written")
	said, err := m.run(t.Context(), program(t, "env >&2; sleep 0.3; echo changed > "+to), &tail{})
	if b, _ := os.ReadFile(to); len(b) > 0 || err == nil {
		t.Errorf("it wrote %q, %v", b, err)
	}
	if !strings.Contains(said, "LC_ALL=C") || strings.Contains(said, "very-secret") {
		t.Errorf("its environment: %s", said)
	}

	ctx, cancel := context.WithTimeout(t.Context(), 200*time.Millisecond)
	defer cancel()
	m = &Meter{ffmpeg: program(t, "exec sleep 60"), ffprobe: "ffprobe", limit: time.Minute}
	if _, err := m.Measure(ctx, path); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("the job ends: %v", err)
	}
}

func TestMemoryHasALimit(t *testing.T) {
	m := &Meter{limit: 20 * time.Second}
	if _, err := m.run(t.Context(), "sh", &tail{}, "-c", "sleep 0.3; x=0123456789abcdef; while :; do x=$x$x; done"); err == nil || errors.Is(err, ErrTimeout) {
		t.Errorf("it takes all it wants: %v", err)
	}
}

func TestPowerAndLevels(t *testing.T) {
	near(t, "power", power(-20), 0.01, 1e-12)
	l := newLevels(1000, 1, 10)
	b := binary.LittleEndian.AppendUint32(nil, math.Float32bits(float32(math.NaN())))
	b = binary.LittleEndian.AppendUint32(b, math.Float32bits(-1))
	for _, c := range b { // in the smallest pieces
		if _, err := l.Write([]byte{c}); err != nil {
			t.Fatal(err)
		}
	}
	if l.samples() != 2 || l.full != 1 {
		t.Errorf("%+v", l)
	}
}
