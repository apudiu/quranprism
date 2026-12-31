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

// mostTags is how much of a file may be titles and the like. A picture is larger.
const mostTags = 64 << 10

type frames struct {
	sha256               string
	bytes                int64
	sampleRate, channels int
	perFrame             int   // samples
	count                int64 // without the one that only holds a header
	audioBytes           int64
	cut                  bool // the last frame is not whole
}

func (f *frames) samples() int64 { return f.count * int64(f.perFrame) }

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

// told is the number of frames that the first frame names, if it is a header that some
// encoders write (Xing, Info or VBRI).
func told(h header, frame []byte) (count int64, isHeader bool) {
	at := 4 + map[[2]bool]int{{true, true}: 17, {true, false}: 32, {false, true}: 9, {false, false}: 17}[[2]bool{h.mpeg1, h.channels == 1}]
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

func readFrames(path string) (*frames, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("media: %w", err)
	}
	defer func() { _ = file.Close() }()
	hash := sha256.New()
	in := &counted{r: io.TeeReader(file, hash)}
	r := bufio.NewReaderSize(in, 1<<16)

	f, err := walk(r)
	if err != nil {
		return nil, err
	}
	if _, err := io.Copy(io.Discard, r); err != nil {
		return nil, fmt.Errorf("media: %w", err)
	}
	f.sha256, f.bytes = hex.EncodeToString(hash.Sum(nil)), in.n
	return f, nil
}

type counted struct {
	r io.Reader
	n int64
}

func (c *counted) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.n += int64(n)
	return n, err
}

func walk(r *bufio.Reader) (*frames, error) {
	if err := skipTags(r); err != nil {
		return nil, err
	}
	var f frames
	var first header
	var named int64
	for {
		b, err := r.Peek(4)
		if err != nil && !errors.Is(err, io.EOF) {
			return nil, fmt.Errorf("media: %w", err)
		}
		h, ok := readHeader(b)
		if !ok {
			break
		}
		begin := first.length == 0
		if begin {
			first = h
			f.sampleRate, f.channels, f.perFrame = h.sampleRate, h.channels, h.perFrame
		} else if h.sampleRate != first.sampleRate || h.channels != first.channels {
			return nil, refuse("foreign_data", "it changes its sample rate or its channels on the way")
		}
		frame, err := r.Peek(h.length)
		if err != nil {
			if !errors.Is(err, io.EOF) {
				return nil, fmt.Errorf("media: %w", err)
			}
			f.cut = true
			break
		}
		isHeader := false
		if begin {
			named, isHeader = told(h, frame)
		}
		if !isHeader {
			f.count++
			f.audioBytes += int64(h.length)
		}
		_, _ = r.Discard(h.length)
	}
	if f.count == 0 {
		return nil, refuse("not_mp3", "it is no MP3")
	}
	// Some encoders count the header as a frame, and some do not.
	if named > 0 && (named < f.count-1 || named > f.count+1) {
		return nil, refuse("false_length", fmt.Sprintf("its header names %d frames, and it has %d", named, f.count))
	}
	if !f.cut {
		if err := checkRest(r); err != nil {
			return nil, err
		}
	}
	return &f, nil
}

// skipTags goes past ID3v2 tags and the zeros that some programs leave behind them.
func skipTags(r *bufio.Reader) error {
	size := 0
	for {
		b, err := r.Peek(10)
		if err != nil || string(b[:3]) != "ID3" {
			break
		}
		n := 10 + int(b[6]&0x7f)<<21 + int(b[7]&0x7f)<<14 + int(b[8]&0x7f)<<7 + int(b[9]&0x7f)
		if b[5]&0x10 != 0 {
			n += 10 // the same again at its end
		}
		if size += n; size > mostTags {
			return refuse("foreign_data", "there is a picture or something else that is large in its tags")
		}
		if _, err := r.Discard(n); err != nil {
			return refuse("not_mp3", "it is no MP3")
		}
	}
	for ; size <= mostTags; size++ {
		if b, err := r.Peek(1); err != nil || b[0] != 0 {
			break
		}
		_, _ = r.Discard(1)
	}
	return nil
}

// checkRest lets only the known tags stand behind the last frame.
func checkRest(r *bufio.Reader) error {
	rest, err := io.ReadAll(io.LimitReader(r, mostTags+1))
	if err != nil {
		return fmt.Errorf("media: %w", err)
	}
	known := len(bytes.Trim(rest, "\x00")) == 0
	for _, tag := range []string{"TAG", "APETAGEX", "LYRICSBEGIN", "ID3"} {
		known = known || bytes.HasPrefix(rest, []byte(tag))
	}
	if !known || len(rest) > mostTags {
		return refuse("foreign_data", "there is something between its frames or behind them that is no audio")
	}
	return nil
}

// silentMP3 is a file with n frames that hold silence: 128 kbps, 44.1 kHz, stereo.
func silentMP3(n int) []byte {
	frame := make([]byte, 417)
	copy(frame, []byte{0xff, 0xfb, 0x90, 0x00})
	return bytes.Repeat(frame, n)
}
