// Package media measures MP3 files with ffmpeg. It only reads: no audio is ever changed
// (REC-17), and the kernel is told to let ffmpeg write no file at all. For the worker
// only; the image of the API has no ffmpeg.
package media

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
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
	// FullScaleSamples lie within 1 dB of the loudest that a file can hold, or beyond. A
	// clean recording has a few at most. Where the microphone or the program was driven too
	// hard, the tops of the waves are cut off, and there are hundreds in each second.
	FullScaleSamples int
	// AbruptEnd says that the sound stops instead of fading, or that the last frame is
	// not whole. Whether a word is missing, only a listener can tell (ADM-20).
	AbruptEnd bool
}

// Refusal says why a file cannot be used. Trying again does not help. Every other error
// is ours.
type Refusal struct {
	Code    string // not_mp3, foreign_data, false_length, damaged, no_sound
	Message string
	cause   error
}

func (r *Refusal) Error() string { return "media: " + r.Code + ": " + r.Message }
func (r *Refusal) Unwrap() error { return r.cause }

func refuse(code, message string) error { return &Refusal{Code: code, Message: message} }

// ErrTimeout means that ffmpeg did not come to an end in time.
var ErrTimeout = errors.New("media: ffmpeg took too long")

const (
	timeLimit = 2 * time.Minute // for each program; ffmpeg decodes more than an hour of audio in it
	memory    = 512 << 20
	errorText = 64 << 10 // of what ffmpeg says, the end is kept
)

// Meter measures files.
type Meter struct {
	ffmpeg, ffprobe string
	limit           time.Duration
}

// New takes the ffmpeg that the PATH has. Check says whether there is one.
func New() *Meter { return &Meter{ffmpeg: "ffmpeg", ffprobe: "ffprobe", limit: timeLimit} }

// Module provides the *Meter.
var Module = fx.Module("media", fx.Provide(New))

// CheckOnStart keeps a worker from starting that could not measure anything.
func CheckOnStart(lc fx.Lifecycle, m *Meter, log *slog.Logger) {
	lc.Append(fx.Hook{OnStart: func(ctx context.Context) error {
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
	tmp, err := os.CreateTemp("", "qp-check-*")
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
	// Absolute and with its protocol, no name can be an option or an address.
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, fmt.Errorf("media: %w", err)
	}
	input := []string{"-protocol_whitelist", "file,pipe", "-f", "mp3", "-i", "file:" + abs}
	if err := m.probe(ctx, input); err != nil {
		return nil, err
	}

	pcm := newLevels(frames.sampleRate, frames.channels, frames.samples()+int64(frames.perFrame))
	said, err := m.decode(ctx, pcm, input,
		"[0:a:0]asplit=2[m][p];[m]"+loudness+"[n]", "-map", "[p]", "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1", "-map", "[n]", "-f", "null", "-")
	if err != nil {
		return nil, err
	}
	// Encoders add up to 4,095 samples at each end and name them in the header, and the
	// decoder adds 529 of its own. More than that missing means frames that hold nothing.
	if lost := frames.samples() - pcm.samples(); lost > 2*4095+529+2*int64(frames.perFrame) {
		return nil, refuse("damaged", "a part of it cannot be decoded")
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
	}
	if a.TruePeakDB, err = number(truePeak, said); err != nil {
		return nil, err
	}
	if graph := shortSound(sound, frames.sampleRate); graph != "" {
		if said, err = m.decode(ctx, nil, input, graph, "-map", "[n]", "-f", "null", "-"); err != nil {
			return nil, err
		}
	}
	a.LoudnessLUFS, err = number(integrated, said)
	return a, err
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

// probe refuses whatever else ffmpeg sees in the file: pictures, or a second stream.
func (m *Meter) probe(ctx context.Context, input []string) error {
	var out tail
	args := append([]string{"-v", "error"}, input...)
	said, err := m.run(ctx, m.ffprobe, &out, append(args, "-show_entries", "stream=codec_type,codec_name", "-of", "csv=p=0")...)
	if err != nil {
		return broken(err, said)
	}
	streams := strings.Fields(string(out.b))
	if len(streams) == 0 || streams[0] != "mp3,audio" {
		return refuse("not_mp3", "it is no MP3")
	}
	if len(streams) > 1 {
		return refuse("foreign_data", "there is a picture or a second stream in it")
	}
	return nil
}

func (m *Meter) decode(ctx context.Context, pcm *levels, input []string, graph string, output ...string) (string, error) {
	args := []string{"-nostdin", "-hide_banner", "-nostats", "-v", "info",
		// Without the special instructions of a processor, all of them reckon the same.
		"-cpuflags", "0",
		"-threads", "1", "-filter_complex_threads", "1", "-max_alloc", strconv.Itoa(memory / 4)}
	args = append(append(args, input...), "-filter_complex", graph)
	if pcm == nil {
		said, err := m.run(ctx, m.ffmpeg, &tail{}, append(args, output...)...)
		return said, broken(err, said)
	}
	said, err := m.run(ctx, m.ffmpeg, pcm, append(args, output...)...)
	if pcm.samples() > pcm.most { // then err only says that nobody listened to the end
		return "", refuse("false_length", "more comes out of it than its frames hold")
	}
	return said, broken(err, said)
}

// broken is a refusal if the program ended by itself and called the file bad.
func broken(err error, said string) error {
	var exit *exec.ExitError
	if errors.As(err, &exit) && exit.Exited() {
		return &Refusal{Code: "damaged", Message: "it cannot be decoded", cause: fmt.Errorf("%w: %s", err, lastLine(said))}
	}
	return err
}

func lastLine(said string) string {
	lines := strings.Split(strings.TrimSpace(said), "\n")
	return lines[len(lines)-1]
}
