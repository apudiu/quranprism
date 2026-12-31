package media

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
)

// ffmpeg looks for anything that sounds and passes over the rest without a word. So the
// frames of the file are counted here, one after the other: that shows what lies between
// and behind them, and whether the header tells the truth about their number.

const (
	mostTags  = 1 << 20 // at each end; a cover needs no more
	mostStray = 1441    // the largest frame: what is left when something was cut off
	mostZeros = 64 << 10
)

var notMP3 = refuse("not_mp3", "it is no MP3, or something stands in front of the sound that is no tag. Export it as MP3")

type frames struct {
	sha256               string
	bytes                int64
	sampleRate, channels int
	perFrame             int   // samples
	count                int64 // without the one that only holds a header
	audioBytes           int64
	added                int64 // samples of the encoder that players leave out
	cut                  bool  // the last frame is not whole
	first                header
	from, to             int64 // where the frames lie in the file
	stray                int64 // bytes behind them that are nothing
	tags                 tags
}

func (f *frames) samples() int64 { return f.count * int64(f.perFrame) }

// heard is how many samples a player hears.
func (f *frames) heard() int64 { return f.samples() - f.added }

func (f *frames) bitRate() int {
	return int(f.audioBytes * 8 * int64(f.sampleRate) / f.samples())
}

// header is what the first four bytes of a frame say.
type header struct {
	sampleRate, channels, perFrame int
	length                         int // of the whole frame, in bytes
	mpeg1                          bool
}

var (
	kbpsMPEG1 = [16]int{0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0}
	kbpsMPEG2 = [16]int{0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0}
)

// readHeader reads a frame header of MPEG 1, 2 or 2.5, Layer III.
func readHeader(b []byte) (header, bool) {
	if len(b) < 4 || b[0] != 0xff || b[1]&0xe0 != 0xe0 {
		return header{}, false
	}
	version, layer := b[1]>>3&3, b[1]>>1&3
	rate := b[2] >> 2 & 3
	if version == 1 || layer != 1 || rate == 3 {
		return header{}, false
	}
	h := header{mpeg1: version == 3, channels: 2, perFrame: 1152, sampleRate: [3]int{44100, 48000, 32000}[rate]}
	kbps := kbpsMPEG1[b[2]>>4]
	switch version {
	case 2:
		h.sampleRate /= 2
	case 0:
		h.sampleRate /= 4
	}
	if !h.mpeg1 {
		h.perFrame, kbps = 576, kbpsMPEG2[b[2]>>4]
	}
	if kbps == 0 {
		return header{}, false
	}
	if b[3]>>6 == 3 {
		h.channels = 1
	}
	h.length = h.perFrame/8*kbps*1000/h.sampleRate + int(b[2]>>1&1)
	return h, true
}

// isFree is true for a header that does not name its bit rate.
func isFree(b []byte) bool {
	if len(b) < 4 || b[2]>>4 != 0 {
		return false
	}
	_, ok := readHeader([]byte{b[0], b[1], b[2] | 0x90, b[3]})
	return ok
}

// headerAt is where the header of an encoder lies in the first frame.
func headerAt(h header) int {
	switch {
	case h.mpeg1 && h.channels == 2:
		return 4 + 32
	case h.mpeg1 || h.channels == 2:
		return 4 + 17
	}
	return 4 + 9
}

// decoderDelay is how many samples every decoder needs before the first one comes out.
const decoderDelay = 529

// added is how many samples the header of the encoder says to leave out, at both ends. The
// programs that write this part are the ones whose word players take for it.
func added(h header, frame []byte) int64 {
	at := headerAt(h)
	if len(frame) < at+8 || string(frame[at:at+4]) == "VBRI" {
		return 0
	}
	flags := int(frame[at+7])
	at += 8 + 4*(flags&1) + 4*(flags>>1&1) + 100*(flags>>2&1) + 4*(flags>>3&1) // counts, table, quality
	if len(frame) < at+24 {
		return 0
	}
	switch string(frame[at : at+4]) {
	case "LAME", "Lavf", "Lavc":
	default:
		return 0
	}
	v := int64(frame[at+21])<<16 | int64(frame[at+22])<<8 | int64(frame[at+23])
	return v>>12 + decoderDelay + max(0, v&0xfff-decoderDelay)
}

// told is the number of frames that the first frame names, if it is a header that some
// encoders write (Xing, Info or VBRI).
func told(h header, frame []byte) (count int64, isHeader bool) {
	at := headerAt(h)
	if len(frame) >= at+12 && (string(frame[at:at+4]) == "Xing" || string(frame[at:at+4]) == "Info") {
		if frame[at+7]&1 == 0 {
			return 0, true
		}
		return int64(binary.BigEndian.Uint32(frame[at+8:])), true
	}
	if len(frame) >= 36+18 && string(frame[36:40]) == "VBRI" {
		return int64(binary.BigEndian.Uint32(frame[36+14:])), true
	}
	return 0, false
}

// readFrames reads the whole file: its fingerprint, its tags and its frames.
func readFrames(path string) (*frames, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("media: %w", err)
	}
	defer func() { _ = file.Close() }()
	hash := sha256.New()
	size, err := io.Copy(hash, file)
	if err != nil {
		return nil, fmt.Errorf("media: %w", err)
	}
	f, err := walk(file, size)
	if err != nil {
		return nil, err
	}
	f.sha256, f.bytes = hex.EncodeToString(hash.Sum(nil)), size
	return f, nil
}

func walk(file io.ReaderAt, size int64) (*frames, error) {
	var f frames
	begin := make([]byte, min(size, mostTags+1))
	if _, err := file.ReadAt(begin, 0); err != nil && !errors.Is(err, io.EOF) {
		return nil, fmt.Errorf("media: %w", err)
	}
	n, more := f.tags.front(begin)
	if n > mostTags || more && size > mostTags {
		return nil, refuse("tags_too_large", "its tags have more than 1 MB. Make the cover smaller, or remove it")
	}
	if more || int64(n) == size {
		return nil, notMP3
	}
	f.from = int64(n)

	// The tags behind go first: a last frame that is cut off would reach into them.
	end := make([]byte, min(size-f.from, mostTags+1))
	if _, err := file.ReadAt(end, size-int64(len(end))); err != nil && !errors.Is(err, io.EOF) {
		return nil, fmt.Errorf("media: %w", err)
	}
	size -= int64(len(end) - f.tags.back(end))
	if err := f.walk(bufio.NewReaderSize(io.NewSectionReader(file, f.from, size-f.from), 1<<16)); err != nil {
		return nil, err
	}
	if !f.cut {
		rest := make([]byte, min(size-f.to, mostTags+1))
		if _, err := file.ReadAt(rest, f.to); err != nil && !errors.Is(err, io.EOF) {
			return nil, fmt.Errorf("media: %w", err)
		}
		if err := f.checkRest(rest); err != nil {
			return nil, err
		}
	}
	return &f, f.tags.refusal()
}

func (f *frames) walk(r *bufio.Reader) error {
	f.to = f.from
	var named int64
	for {
		b, err := r.Peek(4)
		if err != nil && !errors.Is(err, io.EOF) {
			return fmt.Errorf("media: %w", err)
		}
		h, ok := readHeader(b)
		if !ok {
			if f.first.length == 0 && isFree(b) {
				return refuse("free_format", "it is an MP3 in free format, which many browsers do not play. Export it with 64 to 192 kbps")
			}
			break
		}
		begin := f.first.length == 0
		if begin {
			f.first = h
			f.sampleRate, f.channels, f.perFrame = h.sampleRate, h.channels, h.perFrame
		} else if !f.goesOn(h) {
			return refuse("format_changes", "it changes its sample rate or its channels on the way, as when two files were joined. Export it anew as one file")
		}
		frame, err := r.Peek(h.length)
		if err != nil {
			if !errors.Is(err, io.EOF) {
				return fmt.Errorf("media: %w", err)
			}
			f.cut = true
			break
		}
		isHeader := false
		if begin {
			if named, isHeader = told(h, frame); isHeader {
				f.added = added(h, frame)
			}
		}
		if !isHeader {
			f.count++
			f.audioBytes += int64(h.length)
		}
		_, _ = r.Discard(h.length)
		f.to += int64(h.length)
	}
	if f.count == 0 {
		return notMP3
	}
	// Some encoders count the header as a frame, and some do not.
	if named > 0 && (named < f.count-1 || named > f.count+1) {
		return refuse("false_length", fmt.Sprintf("its header names %d frames, and it has %d: it was cut or joined after it was made, or did not arrive whole. Export it anew", named, f.count))
	}
	return nil
}

// goesOn says whether h can follow in the same file.
func (f *frames) goesOn(h header) bool {
	return h.sampleRate == f.sampleRate && h.channels == f.channels && h.perFrame == f.perFrame
}

// checkRest looks at what lies behind the last frame and in front of the last tags.
func (f *frames) checkRest(rest []byte) error {
	foreign := false
	for i := 0; i+4 <= len(rest) && !foreign; i++ {
		h, ok := readHeader(rest[i:])
		foreign = ok && f.goesOn(h) && h.mpeg1 == f.first.mpeg1 && i+h.length <= len(rest) // the sound goes on there
	}
	whole := len(rest)
	rest = bytes.TrimLeft(rest, "\x00")
	zeros := whole - len(rest)
	for _, tag := range []string{"ID3", "APETAGEX", "TAG"} { // in front of a tag that was taken off already
		if bytes.HasPrefix(rest, []byte(tag)) {
			n, _ := f.tags.front(rest)
			rest = rest[n:]
			break
		}
	}
	stray := len(bytes.TrimRight(rest, "\x00"))
	zeros += len(rest) - stray
	foreign = foreign || stray > mostStray || zeros > mostZeros
	if foreign {
		return refuse("foreign_data", "there is something between its frames, or a lot behind them, that is neither sound nor a tag. Export it anew, or ask the source for a clean file")
	}
	f.stray = int64(stray + zeros)
	return nil
}

// silentMP3 is a file with n frames that hold silence: 128 kbps, 44.1 kHz, stereo.
func silentMP3(n int) []byte {
	frame := make([]byte, 417)
	copy(frame, []byte{0xff, 0xfb, 0x90, 0x00})
	return bytes.Repeat(frame, n)
}
