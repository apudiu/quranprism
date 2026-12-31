//go:build integration

package media

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"math"
	"math/rand/v2"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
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
	for db, want := range map[float64]bool{-17: false, -1.5: false, 3: true} {
		a := measure(t, tone{DB: db}.Bytes(t))
		if got := a.FullScaleSamples > 10_000; got != want || !want && a.FullScaleSamples > 0 {
			t.Errorf("%v dB: %d samples", db, a.FullScaleSamples)
		}
	}
}

// The tops of a pure tone at twice full scale are all cut off: nothing is louder.
func TestLouderThanFullScale(t *testing.T) {
	var r *Refusal
	if a, err := New().Measure(t.Context(), mediatest.File(t, tone{DB: 9}.Bytes(t))); !errors.As(err, &r) || r.Code != "damaged" {
		t.Errorf("%+v, %v", a, err)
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
		if again := measure(t, b); !reflect.DeepEqual(again, first) {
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
	mono := tone{Args: []string{"-write_xing", "0", "-id3v2_version", "0"}}
	stereo := mono
	stereo.Stereo = true
	red := filepath.Join(t.TempDir(), "red.png")
	mediatest.FFmpeg(t, "-f", "lavfi", "-i", "color=red:s=16x16", "-frames:v", "1", red)
	picture := convert("p.mp3", "-i", in, "-i", red, "-map", "0", "-map", "1", "-c", "copy", "-disposition:v", "attached_pic")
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
		"a page as its cover":      {join(id3(3, frame3("APIC", 0, apic([]byte("<html>"))), 0), good), "cover_unusable"},
		"a program behind it":      {join(good, []byte("PK\x03\x04"), bytes.Repeat([]byte(" and so on"), 200)), "foreign_data"},
		"another file behind it":   {join(good, good), "foreign_data"},
		"a tag, and a file behind": {append(append(slices.Clone(good), "TAG"...), good...), "foreign_data"},
		"names more than it has":   {lying(named * 3), "false_length"},
		"names less than it has":   {lying(named / 3), "false_length"},
		"cut off, with its header": {good[:len(good)/2], "false_length"},
		"other sample rate at end": {append(tone{Args: []string{"-write_xing", "0", "-id3v2_version", "0"}}.Bytes(t), tone{SampleRate: 48000, Args: []string{"-write_xing", "0", "-id3v2_version", "0"}}.Bytes(t)...), "format_changes"},
		"other channels at end":    {join(mono.Bytes(t), stereo.Bytes(t)), "format_changes"},
		"frames that hold nothing": {silentMP3(200), "no_sound"},
		"headers with rubbish":     {random, "foreign_data"},
		"silence":                  {tone{DB: -90}.Bytes(t), "no_sound"},
	} {
		var r *Refusal
		if a, err := New().Measure(t.Context(), mediatest.File(t, c.b)); !errors.As(err, &r) || r.Code != c.want {
			t.Errorf("%s: %+v, %v, want %s", name, a, err, c.want)
		}
	}
	// What publishers put around the sound is no reason, and changes no number.
	plain := measure(t, good)
	for name, c := range map[string]struct {
		b    []byte
		want []string
	}{
		"a title at both ends": {convert("t.mp3", "-i", in, "-c:a", "copy", "-metadata", "title=Test", "-write_id3v1", "1"), []string{Tags}},
		"a cover":              {picture, []string{Cover, Tags}},
		"APE and Lyrics3":      {join(good, lyrics, ape("whole", apeItem("Title", []byte("Tone"))), id3v1), []string{Tags}},
		"APE of version 1":     {join(good, ape("footer", apeItem("Title", []byte("Tone")))), []string{Tags}},
		"stray bytes":          {join(good, []byte("\r\n\xff\xfb\x90")), []string{Tags, TrailingBytes}},
	} {
		a := measure(t, c.b)
		if !slices.Equal(a.Findings, c.want) {
			t.Errorf("%s: %q", name, a.Findings)
		}
		a.SHA256, a.Bytes, a.TagBytes, a.StrayBytes, a.Findings = plain.SHA256, plain.Bytes, plain.TagBytes, plain.StrayBytes, plain.Findings
		if !reflect.DeepEqual(a, plain) {
			t.Errorf("%s: %+v, without %+v", name, a, plain)
		}
	}
	if p, err := New().CoverOf(mediatest.File(t, picture)); err != nil || p == nil || p.Type != "image/png" || !bytes.HasSuffix(p.Data, []byte("IEND\xaeB\x60\x82")) {
		t.Errorf("the cover: %v, %v", p, err)
	}
	if p, err := New().CoverOf(in); err != nil || p != nil {
		t.Errorf("there is none: %v, %v", p, err)
	}
}

// The files of testdata were written by the real LAME; see make.sh there.
func TestFilesOfLAME(t *testing.T) {
	for name, findings := range map[string][]string{
		"lame-cbr": nil, "lame-vbr-crc": nil, "lame-no-header": nil, "lame-abr-cover": {Cover, Tags},
	} {
		a, err := New().Measure(t.Context(), "testdata/"+name+".mp3")
		if err != nil {
			t.Error(name, err)
			continue
		}
		want, by := int64(1000), int64(1)
		if name == "lame-no-header" { // what was added cannot be told from the rest
			want, by = 1040, 40
		}
		near(t, name+": duration", a.DurationMS, want, by)
		near(t, name+": true peak", a.TruePeakDB, -7.1, 0.5)
		if !slices.Equal(a.Findings, findings) || a.AbruptEnd {
			t.Errorf("%s: %+v", name, a)
		}
	}
	var r *Refusal
	if _, err := New().Measure(t.Context(), "testdata/lame-free-format.mp3"); !errors.As(err, &r) || r.Code != "free_format" {
		t.Error(err)
	}
}

// Whatever a disk or a transfer does to the sound: the file is refused, or it is hardly
// heard. The headers stay, so that only the decoder can tell.
func TestDamage(t *testing.T) {
	good := tone{MS: 3000, Args: []string{"-write_xing", "0", "-id3v2_version", "0"}}.Bytes(t)
	random := rand.New(rand.NewPCG(1, 2))
	refused := 0
	const files = 30
	for i := range files {
		b := slices.Clone(good)
		for range 3 {
			at := 418*(10+random.IntN(80)) + 4
			for at < len(b) && at%418 != 0 && at < 1<<20 && (b[at] != 0xff || b[min(at+1, len(b)-1)]&0xe0 != 0xe0) {
				b[at] = byte(random.IntN(255))
				at++
			}
		}
		a, err := New().Measure(t.Context(), mediatest.File(t, b))
		var r *Refusal
		switch {
		case errors.As(err, &r) && r.Code == "damaged":
			refused++
		case err != nil:
			t.Errorf("%d: %v", i, err)
		default:
			t.Logf("%d passes: %g LUFS, %g dBTP", i, a.LoudnessLUFS, a.TruePeakDB)
		}
	}
	t.Logf("%d of %d refused", refused, files)
	if refused < files*9/10 {
		t.Errorf("only %d of %d are refused", refused, files)
	}
}

// Numbers that no recording has are refused, though ffmpeg has nothing to say; and so is a
// file that it complains about, though the numbers are good.
func TestNumbersThatCannotBe(t *testing.T) {
	path := mediatest.File(t, tone{}.Bytes(t))
	for name, c := range map[string]struct {
		peak, loudness, says, args string
		want                       bool
	}{
		"usual":                  {"-1.0", "-17.0", "", "", false},
		"clipped":                {"3.4", "-0.1", "", "", false},
		"a peak of rubbish":      {"6.1", "-17.0", "", "", true},
		"louder than full scale": {"3.0", "0.1", "", "", true},
		"a warning":              {"-1.0", "-17.0", "[mp3 @ 0x5d3e] [warning] Estimating duration from bitrate", "", false},
		"a frame is wrong":       {"-1.0", "-17.0", "[mp3float @ 0x5d3e] [error] invalid new backstep -1", "", true},
		"a part is missing":      {"-1.0", "-17.0", "", " -t 1.9", true},
	} {
		script := "cat <<E >&2\n" + c.says + "\n    I:         " + c.loudness + " LUFS\n    Peak:       " + c.peak + " dBFS\nE\n" + `exec ffmpeg -v error -i ` + path + c.args + ` -f f32le -`
		m := &Meter{ffmpeg: program(t, "PATH="+os.Getenv("PATH")+"\n"+script), limit: time.Minute}
		_, err := m.Measure(t.Context(), path)
		var r *Refusal
		if got := errors.As(err, &r) && r.Code == "damaged"; got != c.want || !got && err != nil {
			t.Errorf("%s: %v, %v", name, err, errors.Unwrap(err))
		}
	}
}

func TestNoisyPause(t *testing.T) {
	for db, want := range map[float64]bool{-75: false, -50: true} {
		a := measure(t, tone{MS: 8000, DB: -17, PauseMS: 3000, EndMS: 1000, NoiseDB: db}.Bytes(t))
		if slices.Contains(a.Findings, SilenceUnclear) != want {
			t.Errorf("noise of %g dB: %+v", db, a)
		}
		near(t, "noise", a.NoiseDB, db, 3)
	}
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
		m := &Meter{ffmpeg: program(t, script), limit: 500 * time.Millisecond}
		if _, err := m.Measure(t.Context(), path); !errors.Is(err, ErrTimeout) || errors.As(err, &refused) {
			t.Errorf("%s: %v", name, err)
		}
		if d := time.Since(begin); d > 5*time.Second {
			t.Errorf("%s: %s", name, d)
		}
	}

	begin := time.Now()
	// It talks and talks: neither our memory nor the time is used up.
	m := &Meter{ffmpeg: program(t, "exec cat /dev/zero"), limit: 20 * time.Second}
	if _, err := m.Measure(t.Context(), path); !errors.As(err, &refused) || refused.Code != "damaged" {
		t.Errorf("endless output: %v", err)
	}
	if d := time.Since(begin); d > 5*time.Second {
		t.Errorf("endless output is read for %s", d)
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
	m = &Meter{ffmpeg: program(t, "exec sleep 60"), limit: time.Minute}
	if _, err := m.Measure(ctx, path); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("the job ends: %v", err)
	}
}

func TestFFmpegCannotReadOurSecrets(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root reads everything")
	}
	m := &Meter{limit: time.Minute}
	look := func() (string, error) {
		var out tail
		_, err := m.run(t.Context(), "sh", &out, "-c", "cat /proc/$PPID/environ && ls -l /proc/$PPID/fd")
		return string(out.b), err
	}
	if said, err := look(); err != nil || !strings.Contains(said, "PATH=") {
		t.Fatalf("this test sees nothing: %q, %v", said, err)
	}
	if err := hideFromChildren(); err != nil {
		t.Fatal(err)
	}
	if said, err := look(); err == nil || said != "" {
		t.Errorf("it reads %q, %v", said, err)
	}
}

func TestMemoryHasALimit(t *testing.T) {
	m := &Meter{limit: 20 * time.Second}
	for mb, want := range map[string]bool{"300": true, "700": false} { // at once, and after the limit is set
		_, err := m.run(t.Context(), "sh", &tail{}, "-c", "sleep 0.5; exec dd if=/dev/zero of=/dev/null count=1 bs="+mb+"M")
		if (err == nil) != want || errors.Is(err, ErrTimeout) {
			t.Errorf("%s MB: %v", mb, err)
		}
	}
}

func TestProcessorTimeHasALimit(t *testing.T) {
	cmd := exec.CommandContext(t.Context(), "sh", "-c", "while :; do :; done")
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	if err := limitProcess(cmd.Process.Pid, 0); err != nil { // one second
		t.Error(err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err := <-done:
		if err == nil {
			t.Error("it ended by itself")
		}
	case <-time.After(30 * time.Second):
		_ = cmd.Process.Kill()
		t.Error("it goes on for good")
	}
}

// What a strange file could do is held down by options, and no number shows it when one of
// them is missing.
func TestWhatFFmpegIsTold(t *testing.T) {
	path := mediatest.File(t, tone{}.Bytes(t))
	m := &Meter{ffmpeg: program(t, `for a; do printf '%s\n' "$a"; done >&2; exit 1`), limit: time.Minute}
	_, err := m.Measure(t.Context(), path)
	if err == nil {
		t.Fatal("it failed")
	}
	pcm := newLevels(44100, 1, 1)
	said, _ := m.run(t.Context(), m.ffmpeg, pcm, m.arguments([]string{"-i", "x"}, "graph")...)
	for _, want := range []string{"-nostdin", "-cpuflags\n0", "-threads\n1", "-max_alloc\n134217728"} {
		if !strings.Contains(said, want+"\n") {
			t.Errorf("%q is missing in %q", want, said)
		}
	}
	in := strings.Join(input("/a/b", &frames{from: 3, to: 9}), " ")
	if in != "-protocol_whitelist subfile,file -f mp3 -i subfile,,start,3,end,9,,:file:/a/b" {
		t.Error(in)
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
