//go:build integration

// Package mediatest makes MP3 files for tests with ffmpeg: a steady tone, and never
// anything that could be taken for speech or a recitation.
package mediatest

import (
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Tone is a file. What is left out is chosen so that nothing about it is unusual.
type Tone struct {
	MS         int      // of the tone with its pause and without the silence around it; 2000
	Hz         int      // 220
	DB         float64  // the peak in dBFS, -17. Above 0 the tone is clipped, as by a bad recording.
	StartMS    int      // of silence in front
	EndMS      int      // of silence behind
	PauseMS    int      // of silence in the middle
	NoiseDB    float64  // the level of a noise under all of it, in dBFS; 0 for none
	Stops      bool     // ends at full strength and does not fade
	Stereo     bool     // the same on both sides
	SampleRate int      // 44100
	Kbps       int      // 128
	Args       []string // for ffmpeg, in front of the name of the output
}

func or[T comparable](x, otherwise T) T {
	var zero T
	if x == zero {
		return otherwise
	}
	return x
}

// Bytes is the file.
func (o Tone) Bytes(t testing.TB) []byte {
	t.Helper()
	ms, rate := or(o.MS, 2000), or(o.SampleRate, 44100)
	filter := []string{fmt.Sprintf("aevalsrc=pow(10\\,%g/20)*sin(2*PI*%d*t):s=%d:d=%g", or(o.DB, -17), or(o.Hz, 220), rate, seconds(ms))}
	if o.PauseMS > 0 {
		from := (ms - o.PauseMS) / 2
		filter = append(filter, fmt.Sprintf("volume=0:enable=between(t\\,%g\\,%g)", seconds(from), seconds(from+o.PauseMS)))
	}
	if fade := min(150, ms/2); !o.Stops {
		filter = append(filter, fmt.Sprintf("afade=out:st=%g:d=%g", seconds(ms-fade), seconds(fade)))
	}
	if o.StartMS > 0 {
		filter = append(filter, fmt.Sprintf("adelay=%d", o.StartMS))
	}
	if o.EndMS > 0 {
		filter = append(filter, fmt.Sprintf("apad=pad_dur=%g", seconds(o.EndMS)))
	}
	graph := strings.Join(filter, ",")
	if o.NoiseDB != 0 {
		all := ms + o.StartMS + o.EndMS
		// Noise between -a and a has a level of a/√3.
		graph += fmt.Sprintf("[tone];anoisesrc=a=%g:seed=1:r=%d:d=%g[noise];[tone][noise]amix=normalize=0", math.Pow(10, o.NoiseDB/20)*math.Sqrt(3), rate, seconds(all))
	}
	filter = []string{graph, "aformat=s16"} // this is where it is clipped
	if o.Stereo {
		filter = append(filter, "pan=stereo|c0=c0|c1=c0") // -ac 2 would turn it down by 3 dB
	}
	args := []string{"-f", "lavfi", "-i", strings.Join(filter, ","), "-c:a", "libmp3lame", "-b:a", fmt.Sprintf("%dk", or(o.Kbps, 128))}
	args = append(append(args, o.Args...), "-f", "mp3")
	// To a file and not to a pipe: the header is only written at the end.
	to := filepath.Join(t.TempDir(), "tone.mp3")
	FFmpeg(t, append(args, to)...)
	b, err := os.ReadFile(to)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func seconds(ms int) float64 { return float64(ms) / 1000 }

// File writes b to a file and returns its path.
func File(t testing.TB, b []byte) string {
	t.Helper()
	at := filepath.Join(t.TempDir(), "test.mp3")
	if err := os.WriteFile(at, b, 0o600); err != nil {
		t.Fatal(err)
	}
	return at
}

// FFmpeg runs it, for files that no Tone describes.
func FFmpeg(t testing.TB, args ...string) {
	t.Helper()
	if out, err := exec.CommandContext(t.Context(), "ffmpeg", append([]string{"-nostdin", "-v", "error"}, args...)...).CombinedOutput(); err != nil {
		t.Fatalf("ffmpeg: %v: %s", err, out)
	}
}
