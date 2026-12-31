// Package media measures MP3 files with ffmpeg. It only reads: no audio is ever changed
// (REC-17), and the kernel is told to let ffmpeg write no file at all. For the worker
// only; the image of the API has no ffmpeg.
package media

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.uber.org/fx"
)

// Audio is what was measured of one file. The same file gives the same numbers.
type Audio struct {
	SHA256     string // lower-case hex
	Bytes      int64
	Channels   int
	SampleRate int
	BitRate    int // per second, the mean of all frames
	// DurationMS counts the samples that a player hears, without what the encoder added
	// around them. It is never taken from a header (REC-5).
	DurationMS int64
	// LoudnessLUFS is the integrated loudness of EBU R 128 (REC-17). See shortSound for
	// files that are too short for it.
	LoudnessLUFS float64
	TruePeakDB   float64 // dBTP
	// Silence at the ends, and the longest one between them.
	SilenceStartMS, SilenceEndMS, SilenceInsideMS int64
	// FullScaleSamples lie within 1 dB of the loudest that a file can hold, or beyond.
	// Cut tops of waves give thousands in each second. Two limits: a clean file that was
	// brought close to full scale has some too (up to about 50 a second), and one that was
	// turned down after its tops were cut has none.
	FullScaleSamples int
	// NoiseDB is the level (dBFS) that the quietest tenth of the file stays below: that of
	// the room, if the voice pauses. SilenceUnclear in Findings says that there is a long
	// part which is quieter than the voice, but not by enough to call it silence.
	NoiseDB float64
	// AbruptEnd says that the sound stops instead of fading, or that the last frame is
	// not whole. Whether a word is missing, only a listener can tell (ADM-20).
	AbruptEnd bool
	// TagBytes are titles, the cover and the like. StrayBytes lie behind the sound and mean
	// nothing.
	TagBytes, StrayBytes int64
	Findings             []string
}

// Findings do not keep a file from being used. Staff see them, because the file is served
// just as it is.
const (
	Cover          = "cover"           // CoverOf shows it
	Tags           = "tags"            // TagBytes; most files have some
	TrailingBytes  = "trailing_bytes"  // StrayBytes
	SilenceUnclear = "silence_unclear" // see Audio.NoiseDB
)

// Refusal says why a file cannot be used, in a sentence that staff can act on. Trying again
// does not help. Every other error is ours.
type Refusal struct {
	// Code is one of not_mp3, free_format, false_length, format_changes, foreign_data,
	// tags_too_large, two_pictures, cover_unusable, embedded_file, damaged, no_sound.
	Code    string
	Message string
	cause   error
}

func (r *Refusal) Error() string { return "media: " + r.Code + ": " + r.Message }
func (r *Refusal) Unwrap() error { return r.cause }

func refuse(code, message string) error { return &Refusal{Code: code, Message: message} }

func damaged(cause string) error {
	return &Refusal{Code: "damaged", Message: "a part of it is damaged and cannot be played. Upload it again, or ask the source for a whole file", cause: errors.New(cause)}
}

// ErrTimeout means that ffmpeg did not come to an end in time.
var ErrTimeout = errors.New("media: ffmpeg took too long")

const (
	timeLimit = 2 * time.Minute // for each run; ffmpeg decodes more than an hour of audio in it
	memory    = 512 << 20
	errorText = 64 << 10 // of what ffmpeg says, the end is kept

	// No recording is louder. Between two samples at full scale an MP3 rises by about 3 dB
	// where its source was clipped; twice full scale is a frame that was decoded from
	// rubbish. Loudness is a mean, and at 0 LUFS a file would be nothing but full scale.
	mostPeak     = 6.0
	mostLoudness = 0.0
)

// Meter measures files.
type Meter struct {
	ffmpeg string
	limit  time.Duration
}

// New takes the ffmpeg that the PATH has. Check says whether there is one.
func New() *Meter { return &Meter{ffmpeg: "ffmpeg", limit: timeLimit} }

// Module provides the *Meter.
var Module = fx.Module("media", fx.Provide(New))

// CheckOnStart keeps a worker from starting that could not measure anything.
func CheckOnStart(lc fx.Lifecycle, m *Meter, log *slog.Logger) {
	lc.Append(fx.Hook{OnStart: func(ctx context.Context) error {
		if err := hideFromChildren(); err != nil {
			return fmt.Errorf("media: %w", err)
		}
		version, err := m.Check(ctx)
		if err != nil {
			return err
		}
		log.Info("ffmpeg ready", "version", version)
		return nil
	}})
}

// Check measures a file of silence, which needs all that any other file needs, and
// returns the version of ffmpeg.
func (m *Meter) Check(ctx context.Context) (string, error) {
	tmp, err := os.CreateTemp("", "qp-file-*") // the name that storage clears away after a kill
	if err != nil {
		return "", fmt.Errorf("media: check: %w", err)
	}
	defer func() { _ = os.Remove(tmp.Name()) }()
	if _, err := tmp.Write(silentMP3(40)); err != nil {
		return "", errors.Join(fmt.Errorf("media: check: %w", err), tmp.Close())
	}
	if err := tmp.Close(); err != nil {
		return "", fmt.Errorf("media: check: %w", err)
	}
	var r *Refusal
	if _, err := m.Measure(ctx, tmp.Name()); !errors.As(err, &r) || r.Code != "no_sound" {
		return "", fmt.Errorf("media: ffmpeg does not work here, it said of a file of silence: %w", errors.Join(err, errors.Unwrap(err)))
	}
	var out tail
	if _, err := m.run(ctx, m.ffmpeg, &out, "-version"); err != nil {
		return "", err
	}
	line, _, _ := strings.Cut(string(out.b), "\n")
	return line, nil
}

// Measure reads the MP3 at path, whose name must be ours, and not that of an upload.
func (m *Meter) Measure(ctx context.Context, path string) (*Audio, error) {
	frames, err := readFrames(path)
	if err != nil {
		return nil, err
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, fmt.Errorf("media: %w", err)
	}
	input := input(abs, frames)

	pcm := newLevels(frames.sampleRate, frames.channels, frames.samples())
	said, err := m.decode(ctx, pcm, input,
		"[0:a:0]asplit=2[m][p];[m]"+loudness+"[n]", "-map", "[p]", "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1", "-map", "[n]", "-f", "null", "-")
	if err != nil {
		return nil, err
	}
	// One frame of difference, because some headers count themselves.
	if lost := frames.heard() - pcm.samples(); lost > int64(frames.perFrame) {
		return nil, damaged(fmt.Sprintf("%d samples are missing", lost))
	}
	sound, ok := pcm.sound()
	if !ok {
		return nil, refuse("no_sound", "there is only silence in it")
	}
	a := &Audio{
		SHA256: frames.sha256, Bytes: frames.bytes,
		Channels: frames.channels, SampleRate: frames.sampleRate, BitRate: frames.bitRate(),
		DurationMS:     pcm.ms(pcm.samples()),
		SilenceStartMS: pcm.ms(sound.from), SilenceEndMS: pcm.ms(pcm.samples() - sound.to), SilenceInsideMS: pcm.ms(sound.pause),
		FullScaleSamples: pcm.full,
		AbruptEnd:        sound.stops || frames.cut,
		NoiseDB:          pcm.noise(),
		TagBytes:         frames.tags.bytes, StrayBytes: frames.stray,
	}
	for finding, there := range map[string]bool{
		Cover: len(frames.tags.pictures) > 0, Tags: a.TagBytes > 0, TrailingBytes: a.StrayBytes > 0, SilenceUnclear: sound.unclear,
	} {
		if there {
			a.Findings = append(a.Findings, finding)
		}
	}
	slices.Sort(a.Findings)
	if a.TruePeakDB, err = number(truePeak, said); err != nil {
		return nil, err
	}
	if a.TruePeakDB > mostPeak {
		return nil, damaged(fmt.Sprintf("a peak of %g dB", a.TruePeakDB))
	}
	if graph := shortSound(sound, frames.sampleRate); graph != "" {
		if said, err = m.decode(ctx, nil, input, graph, "-map", "[n]", "-f", "null", "-"); err != nil {
			return nil, err
		}
	}
	if a.LoudnessLUFS, err = number(integrated, said); err != nil {
		return nil, err
	}
	if a.LoudnessLUFS > mostLoudness {
		return nil, damaged(fmt.Sprintf("a loudness of %g LUFS", a.LoudnessLUFS))
	}
	return a, nil
}

// Outside is what the frames of an MP3 say of it, without a sound being decoded.
type Outside struct {
	SHA256               string // lower-case hex
	Bytes                int64
	Channels, SampleRate int
	BitRate              int // per second, the mean of all frames
}

// Look reads the MP3 at path from the outside, without ffmpeg, so that whoever uploads a file
// hears at once what is wrong with it. It refuses all that Measure refuses for the frames and
// the tags. What the sound is like, only Measure says.
func Look(path string) (Outside, error) {
	f, err := readFrames(path)
	if err != nil {
		return Outside{}, err
	}
	return Outside{SHA256: f.sha256, Bytes: f.bytes, Channels: f.channels, SampleRate: f.sampleRate, BitRate: f.bitRate()}, nil
}

// CoverOf takes the cover out of the MP3 at path, for whoever decides about the file. It is
// nil if there is none. Its type comes from its content, and is one that browsers show.
func CoverOf(path string) (*Picture, error) {
	frames, err := readFrames(path)
	if err != nil || len(frames.tags.pictures) == 0 {
		return nil, err
	}
	return &frames.tags.pictures[0], nil
}

// loudness measures by EBU R 128. A mono file comes out of both speakers, as loud as a
// stereo file with the same voice on both sides, and has to get the same number.
const loudness = "ebur128=peak=true:dualmono=true:framelog=quiet"

// shortSound is the way to measure less than 3 seconds of sound, or "" for more.
//
// EBU R 128 takes the mean of blocks of 400 ms. A word of one second has seven, most of
// them half filled with the silence around it: the same voice then seems up to 3 dB more
// quiet, and would be played louder, just because the Ayah is short. Below 400 ms there is
// no block at all. So the silence at the ends is left out, and the sound repeated until it
// fills the 3 seconds that R 128 calls short-term. What comes out is how loud this voice
// would be if it went on like this. Only the measurement repeats: the file stays as it is.
func shortSound(s sound, rate int) string {
	n, enough := s.to-s.from, int64(3*rate)
	if n >= enough {
		return ""
	}
	return fmt.Sprintf("[0:a:0]atrim=start_sample=%d:end_sample=%d,asetpts=N/SR/TB,aloop=loop=%d:size=%d,%s[n]",
		s.from, s.to, enough/n, n, loudness)
}

var (
	integrated = regexp.MustCompile(`(?m)^\s+I:\s+(\S+) LUFS`)
	truePeak   = regexp.MustCompile(`(?m)^\s+Peak:\s+(\S+) dBFS`)
)

func number(what *regexp.Regexp, said string) (float64, error) {
	found := what.FindAllStringSubmatch(said, -1)
	if found == nil {
		return 0, fmt.Errorf("media: ffmpeg did not say %s: %s", what, lastLine(said))
	}
	x, err := strconv.ParseFloat(found[len(found)-1][1], 64)
	if err != nil || math.IsInf(x, 0) || math.IsNaN(x) {
		return 0, fmt.Errorf("media: ffmpeg said %q for %s", found[len(found)-1][0], what)
	}
	return x, nil
}

// input names the frames of a file and nothing else of it, so that no tag can confuse
// ffmpeg. An absolute path with its protocol is never read as an option or an address.
func input(abs string, f *frames) []string {
	return []string{"-protocol_whitelist", "subfile,file", "-f", "mp3", "-i", fmt.Sprintf("subfile,,start,%d,end,%d,,:file:%s", f.from, f.to, abs)}
}

func (m *Meter) arguments(input []string, graph string) []string {
	args := []string{"-nostdin", "-hide_banner", "-nostats", "-v", "level+info",
		// Without the special instructions of a processor, all of them reckon the same.
		"-cpuflags", "0",
		"-threads", "1", "-filter_complex_threads", "1", "-max_alloc", strconv.Itoa(memory / 4)}
	return append(append(args, input...), "-filter_complex", graph)
}

func (m *Meter) decode(ctx context.Context, pcm *levels, input []string, graph string, output ...string) (string, error) {
	var out io.Writer = &tail{}
	if pcm != nil {
		out = pcm
	}
	said, err := m.run(ctx, m.ffmpeg, out, append(m.arguments(input, graph), output...)...)
	var exit *exec.ExitError
	switch complaint := complaint.FindString(said); {
	case pcm != nil && pcm.samples() > pcm.most: // err then only says that nobody listened to the end
		return "", damaged("more comes out of it than its frames hold")
	case errors.As(err, &exit) && exit.Exited(): // by itself, and not killed
		return "", damaged(fmt.Sprintf("%s: %s", err, lastLine(said)))
	case err != nil:
		return "", err
	case complaint != "": // it goes on after a frame that it cannot decode
		return "", damaged(complaint)
	}
	return said, nil
}

var complaint = regexp.MustCompile(`(?m)^.*\[(error|fatal|panic)\].*$`)

func lastLine(said string) string {
	lines := strings.Split(strings.TrimSpace(said), "\n")
	return lines[len(lines)-1]
}
