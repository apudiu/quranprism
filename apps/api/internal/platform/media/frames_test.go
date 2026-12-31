package media

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"slices"
	"testing"
)

func TestReadHeader(t *testing.T) {
	for _, c := range []struct {
		b    [4]byte
		want header
	}{
		{[4]byte{0xff, 0xfb, 0x90, 0x00}, header{44100, 2, 1152, 417, true}},
		{[4]byte{0xff, 0xfb, 0x92, 0xc0}, header{44100, 1, 1152, 418, true}}, // padded, mono
		{[4]byte{0xff, 0xfa, 0xb4, 0x40}, header{48000, 2, 1152, 576, true}}, // with a checksum, joint stereo
		{[4]byte{0xff, 0xf3, 0x80, 0xc0}, header{22050, 1, 576, 208, false}}, // MPEG 2
		{[4]byte{0xff, 0xe3, 0x88, 0xc0}, header{8000, 1, 576, 576, false}},  // MPEG 2.5
	} {
		if got, ok := readHeader(c.b[:]); !ok || got != c.want {
			t.Errorf("%x: %+v, want %+v", c.b, got, c.want)
		}
	}
	for name, b := range map[string][]byte{
		"too short": {0xff, 0xfb, 0x90}, "no frame": {0xff, 0x1b, 0x90, 0}, "reserved version": {0xff, 0xeb, 0x90, 0},
		"Layer II": {0xff, 0xfd, 0x90, 0}, "AAC": {0xff, 0xf1, 0x50, 0x80}, "free bit rate": {0xff, 0xfb, 0x00, 0},
		"no bit rate": {0xff, 0xfb, 0xf0, 0}, "reserved sample rate": {0xff, 0xfb, 0x9c, 0},
	} {
		if h, ok := readHeader(b); ok {
			t.Errorf("%s: %+v", name, h)
		}
	}
}

func TestWalk(t *testing.T) {
	ten := silentMP3(10)
	withHeader := func(kind string, at int, count uint32) []byte {
		b := slices.Clone(ten)
		copy(b[at:], kind)
		if kind == "VBRI" {
			binary.BigEndian.PutUint32(b[at+14:], count)
		} else {
			b[at+7] = 1
			binary.BigEndian.PutUint32(b[at+8:], count)
		}
		return b
	}
	tag := append([]byte("ID3\x04\x00\x00\x00\x00\x01\x00"), make([]byte, 128)...)
	join := func(parts ...[]byte) []byte { return bytes.Join(parts, nil) }
	for name, c := range map[string]struct {
		b     []byte
		count int64
		cut   bool
		want  string
	}{
		"plain":                      {ten, 10, false, ""},
		"with a header":              {withHeader("Xing", 36, 9), 9, false, ""},
		"which counts itself":        {withHeader("Info", 36, 10), 9, false, ""},
		"and VBRI":                   {withHeader("VBRI", 36, 9), 9, false, ""},
		"one too many":               {withHeader("Xing", 36, 11), 0, false, "false_length"},
		"one too few":                {withHeader("VBRI", 36, 7), 0, false, "false_length"},
		"the last not whole":         {ten[:len(ten)-1], 9, true, ""},
		"tags around it":             {join(tag, tag, make([]byte, 77), ten, []byte("TAG"), make([]byte, 125)), 10, false, ""},
		"zeros behind it":            {join(ten, make([]byte, 500)), 10, false, ""},
		"too many of them":           {join(ten, make([]byte, mostTags+1)), 0, false, "foreign_data"},
		"rubbish behind it":          {join(ten, []byte("rubbish")), 0, false, "foreign_data"},
		"rubbish in the middle":      {join(ten, []byte("rubbish"), ten), 0, false, "foreign_data"},
		"rubbish in front":           {join([]byte("rubbish"), ten), 0, false, "not_mp3"},
		"a tag longer than the file": {join([]byte("ID3\x04\x00\x00\x00\x00\x7f\x7f"), ten), 0, false, "not_mp3"},
		"a very large tag":           {join([]byte("ID3\x04\x00\x00\x7f\x7f\x7f\x7f"), ten), 0, false, "foreign_data"},
	} {
		f, err := walk(bufio.NewReaderSize(bytes.NewReader(c.b), 1<<16))
		var r *Refusal
		if errors.As(err, &r); r != nil && r.Code != c.want || (err != nil) != (c.want != "") {
			t.Errorf("%s: %v, want %q", name, err, c.want)
		}
		if err == nil && (f.count != c.count || f.cut != c.cut) {
			t.Errorf("%s: %+v", name, f)
		}
	}
}

func FuzzWalk(f *testing.F) {
	f.Add(silentMP3(3))
	f.Add([]byte("ID3\x04\x00\x00\x00\x00\x01\x00"))
	f.Fuzz(func(t *testing.T, b []byte) {
		if got, err := walk(bufio.NewReaderSize(bytes.NewReader(b), 1<<16)); err == nil && (got.count == 0 || got.bitRate() <= 0) {
			t.Errorf("%+v", got)
		}
	})
}
