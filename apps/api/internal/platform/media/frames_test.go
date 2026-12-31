package media

import (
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

func layoutOf(b []byte) (*frames, error) { return walk(bytes.NewReader(b), int64(len(b))) }

func join(parts ...[]byte) []byte { return bytes.Join(parts, nil) }

// id3 is an ID3v2 tag of a version with some frames and room behind them.
func id3(version byte, frames []byte, room int) []byte {
	n := len(frames) + room
	return join([]byte{'I', 'D', '3', version, 0, 0, byte(n >> 21 & 0x7f), byte(n >> 14 & 0x7f), byte(n >> 7 & 0x7f), byte(n & 0x7f)}, frames, make([]byte, room))
}

// frame3 is a frame of ID3v2.3.
func frame3(id string, flags byte, data []byte) []byte {
	return join([]byte(id), binary.BigEndian.AppendUint32(nil, uint32(len(data))), []byte{0, flags}, data)
}

func ape(where string, items ...[]byte) []byte {
	all := join(items...)
	line := func(flags uint32) []byte {
		b := binary.LittleEndian.AppendUint32([]byte("APETAGEX"), 2000)
		b = binary.LittleEndian.AppendUint32(b, uint32(len(all)+32))
		b = binary.LittleEndian.AppendUint32(b, uint32(len(items)))
		return append(binary.LittleEndian.AppendUint32(b, flags), make([]byte, 8)...)
	}
	if where == "footer" {
		return join(all, line(0))
	}
	return join(line(0xa0000000), all, line(0x80000000))
}

func apeItem(key string, value []byte) []byte {
	return join(binary.LittleEndian.AppendUint32(nil, uint32(len(value))), make([]byte, 4), []byte(key), []byte{0}, value)
}

var (
	png    = []byte("\x89PNG\r\n\x1a\n and what \xff\x00\xff\xe0 a picture holds")
	jpeg   = []byte("\xff\xd8\xff\xe0\x00\x10JFIF\x00 a picture")
	apic   = func(data []byte) []byte { return join([]byte("\x00image/x\x00\x03front\x00"), data) }
	title  = frame3("TIT2", 0, []byte("\x00Tone"))
	lyrics = []byte("LYRICSBEGINLYR00005hello000024LYRICS200")
	id3v1  = join([]byte("TAG"), make([]byte, 125))
)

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
	mono := slices.Clone(ten)
	for i := 3; i < len(mono); i += 417 {
		mono[i] = 0xc0
	}
	free := bytes.Repeat(append([]byte{0xff, 0xfb, 0x00, 0x00}, make([]byte, 400)...), 9)
	for name, c := range map[string]struct {
		b           []byte
		count       int64
		tags, stray int
		cut         bool
	}{
		"plain":                          {b: ten, count: 10},
		"with a header":                  {b: withHeader("Xing", 36, 9), count: 9},
		"which counts itself":            {b: withHeader("Info", 36, 10), count: 9},
		"which names no number":          {b: withHeader("Info", 36, 0), count: 9},
		"and VBRI":                       {b: withHeader("VBRI", 36, 9), count: 9},
		"the last not whole":             {b: ten[:len(ten)-1], count: 9, cut: true},
		"the last not whole, and a tag":  {b: join(ten[:len(ten)-1], id3v1), count: 9, cut: true, tags: 128},
		"ID3v2 twice, zeros behind it":   {b: join(id3(4, title, 100), id3(3, nil, 128), make([]byte, 77), ten), count: 10, tags: 125 + 138 + 77},
		"ID3v2.4 with an end":            {b: join([]byte("ID3\x04\x00\x10\x00\x00\x00\x05"), make([]byte, 5), []byte("3DI\x04\x00\x10\x00\x00\x00\x05"), ten), count: 10, tags: 25},
		"a large tag":                    {b: join(id3(3, title, 1_000_000), ten), count: 10, tags: 1_000_010 + len(title)},
		"just 1 MB":                      {b: join(id3(3, nil, mostTags-10), ten), count: 10, tags: mostTags},
		"ID3v1 in front":                 {b: join(id3v1, ten), count: 10, tags: 128},
		"ID3v1 behind":                   {b: join(ten, id3v1), count: 10, tags: 128},
		"TAG+ too":                       {b: join(ten, []byte("TAG+"), make([]byte, 223), id3v1), count: 10, tags: 355},
		"APE in front":                   {b: join(ape("whole", apeItem("Title", []byte("Tone"))), ten), count: 10, tags: 64 + 18},
		"APE behind":                     {b: join(ten, ape("whole", apeItem("Title", []byte("Tone"))), id3v1), count: 10, tags: 64 + 18 + 128},
		"APE of version 1":               {b: join(ten, ape("footer", apeItem("Title", []byte("Tone")))), count: 10, tags: 32 + 18},
		"Lyrics3 in front":               {b: join(lyrics, ten), count: 10, tags: len(lyrics)},
		"Lyrics3 behind":                 {b: join(ten, lyrics, id3v1), count: 10, tags: len(lyrics) + 128},
		"Lyrics3 of version 1":           {b: join(ten, []byte("LYRICSBEGIN[00:01]helloLYRICSEND"), id3v1), count: 10, tags: 32 + 128},
		"ID3v2 behind":                   {b: join(ten, id3(4, title, 9)), count: 10, tags: 19 + len(title)},
		"ID3v2 behind, found by its end": {b: join(ten, []byte("ID3\x04\x00\x10\x00\x00\x00\x05"), make([]byte, 5), []byte("3DI\x04\x00\x10\x00\x00\x00\x05")), count: 10, tags: 25},
		"a line end behind":              {b: join(ten, []byte("\r\n")), count: 10, stray: 2},
		"a line end, then a tag":         {b: join(ten, []byte("\r\n"), id3v1), count: 10, stray: 2, tags: 128},
		"the rest of a frame":            {b: join(ten, ten[10:400]), count: 10, stray: 390},
		"zeros behind":                   {b: join(ten, make([]byte, 5000), id3v1), count: 10, stray: 5000, tags: 128},
	} {
		f, err := layoutOf(c.b)
		if err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		if f.count != c.count || f.cut != c.cut || f.tags.bytes != int64(c.tags) || f.stray != int64(c.stray) {
			t.Errorf("%s: %d frames, cut %v, %d in tags, %d stray", name, f.count, f.cut, f.tags.bytes, f.stray)
		}
		if first, ok := readHeader(c.b[f.from:]); !ok || first.length != 417 || (f.to-f.from)%417 != 0 {
			t.Errorf("%s: the frames lie from %d to %d", name, f.from, f.to)
		}
	}
	for name, c := range map[string]struct {
		b    []byte
		want string
	}{
		"nothing":                     {nil, "not_mp3"},
		"a tag alone":                 {id3(3, title, 0), "not_mp3"},
		"a byte order mark in front":  {join([]byte("\xef\xbb\xbf"), ten), "not_mp3"},
		"a RIFF around it":            {join([]byte("RIFF\x00\x00\x00\x00WAVE"), ten), "not_mp3"},
		"a tag longer than the file":  {join([]byte("ID3\x04\x00\x00\x00\x00\x7f\x7f"), ten), "not_mp3"},
		"free format":                 {free, "free_format"},
		"one frame too many named":    {withHeader("Xing", 36, 11), "false_length"},
		"one too few":                 {withHeader("VBRI", 36, 7), "false_length"},
		"joined with another header":  {join(withHeader("Xing", 36, 9), withHeader("Xing", 36, 9)), "false_length"},
		"it goes from stereo to mono": {join(ten, mono), "format_changes"},
		"one byte more than 1 MB":     {join(id3(3, nil, mostTags-9), ten), "tags_too_large"},
		"more than 1 MB of tags":      {join(id3(3, title, mostTags), ten), "tags_too_large"},
		"many tags with more":         {join(id3(3, nil, 700_000), id3(3, nil, 700_000), ten), "tags_too_large"},
		"more than 1 MB behind":       {join(ten, ape("whole", apeItem("x", make([]byte, mostTags)))), "foreign_data"},
		"rubbish in the middle":       {join(ten, []byte("rubbish"), ten), "foreign_data"},
		"one byte in the middle":      {join(ten, []byte("r"), silentMP3(1)), "foreign_data"},
		"tags in the middle":          {join(ten, id3(3, title, 0), ten), "foreign_data"},
		"a lot of rubbish behind":     {join(ten, bytes.Repeat([]byte("x"), mostStray+1)), "foreign_data"},
		"a lot of zeros behind":       {join(ten, make([]byte, mostZeros+1)), "foreign_data"},
	} {
		var r *Refusal
		if f, err := layoutOf(c.b); !errors.As(err, &r) || r.Code != c.want || r.Message == "" {
			t.Errorf("%s: %+v, %v, want %q", name, f, err, c.want)
		}
	}
}

func TestPictures(t *testing.T) {
	ten := silentMP3(10)
	v22 := join([]byte("PIC\x00\x00"), []byte{byte(len(png) + 6)}, []byte("\x00PNG\x03\x00"), png)
	v24 := func(flags byte, data []byte) []byte {
		n := len(data)
		return join([]byte("APIC\x00\x00"), []byte{byte(n >> 7), byte(n & 0x7f), 0, flags}, data)
	}
	spread := func(b []byte) []byte { return bytes.ReplaceAll(b, []byte{0xff}, []byte{0xff, 0}) }
	whole := id3(3, spread(frame3("APIC", 0, apic(png))), 0)
	whole[5] = 0x80
	extended := id3(3, join([]byte{0, 0, 0, 6, 0, 0, 0, 0, 0, 0}, frame3("APIC", 0, apic(png))), 0)
	extended[5] = 0x40
	long := apic(join(png, bytes.Repeat([]byte("x"), 200))) // its size reads differently in both ways
	for name, c := range map[string]struct {
		b    []byte
		kind string
		want []byte
	}{
		"ID3v2.3":                    {id3(3, join(title, frame3("APIC", 0, apic(png)), title), 50), "image/png", png},
		"JPEG":                       {id3(3, frame3("APIC", 0, apic(jpeg)), 0), "image/jpeg", jpeg},
		"described in UTF-16":        {id3(3, frame3("APIC", 0, join([]byte("\x01image/png\x00\x03\xff\xfea\x00\x00\x00"), png)), 0), "image/png", png},
		"with a group":               {id3(3, frame3("APIC", 0x20, join([]byte{7}, apic(png))), 0), "image/png", png},
		"spread, ID3v2.3":            {whole, "image/png", png},
		"a longer header":            {extended, "image/png", png},
		"ID3v2.2":                    {id3(2, v22, 0), "image/png", png},
		"ID3v2.4":                    {id3(4, v24(0, apic(png)), 0), "image/png", png},
		"spread, with a length":      {id3(4, v24(3, join(make([]byte, 4), spread(apic(png)))), 0), "image/png", png},
		"ID3v2.4 with a size of 2.3": {id3(4, join(frame3("APIC", 0, long), title), 9), "image/png", long[len(apic(nil)):]},
		"APE":                        {ape("whole", apeItem("Cover Art (Front)", join([]byte("cover.png\x00"), png))), "image/png", png},
	} {
		for where, b := range map[string][]byte{"in front": join(c.b, ten), "behind": join(ten, c.b)} {
			f, err := layoutOf(b)
			if err != nil || len(f.tags.pictures) != 1 || f.tags.pictures[0].Type != c.kind || !bytes.Equal(f.tags.pictures[0].Data, c.want) {
				t.Errorf("%s, %s: %v, %+v", name, where, err, f)
			}
		}
	}
	one := frame3("APIC", 0, apic(png))
	for name, c := range map[string]struct {
		b    []byte
		want string
	}{
		"two":                   {id3(3, join(one, title, one), 0), "two_pictures"},
		"one in each tag":       {join(id3(3, one, 0), ape("whole", apeItem("COVER ART (back)", join([]byte{0}, png)))), "two_pictures"},
		"a page":                {id3(3, frame3("APIC", 0, apic([]byte("<html><script>"))), 0), "cover_unusable"},
		"a drawing with script": {id3(3, frame3("APIC", 0, apic([]byte("<svg xmlns='http://www.w3.org/2000/svg'>"))), 0), "cover_unusable"},
		"an address":            {id3(3, frame3("APIC", 0, []byte("\x00-->\x00\x03\x00http://a.test/x.png")), 0), "cover_unusable"},
		"compressed":            {id3(3, frame3("APIC", 0x80, apic(png)), 0), "cover_unusable"},
		"encrypted":             {id3(4, v24(4, apic(png)), 0), "cover_unusable"},
		"nothing in it":         {id3(3, frame3("APIC", 0, nil), 0), "cover_unusable"},
		"another file":          {id3(3, frame3("GEOB", 0, []byte("\x00application/zip\x00\x00\x00PK")), 0), "embedded_file"},
	} {
		var r *Refusal
		if f, err := layoutOf(join(c.b, ten)); !errors.As(err, &r) || r.Code != c.want {
			t.Errorf("%s: %+v, %v, want %q", name, f, err, c.want)
		}
	}
}

func FuzzWalk(f *testing.F) {
	f.Add(silentMP3(3))
	f.Add(join(id3(3, frame3("APIC", 0, apic(png)), 3), silentMP3(3), lyrics, id3v1))
	f.Add(join(id3(4, title, 0), silentMP3(3), ape("whole", apeItem("Cover Art", png))))
	f.Add(join(id3(2, []byte("PIC\x00\x00\x09\x00PNG\x03\x00abc"), 0), silentMP3(2)))
	f.Fuzz(func(t *testing.T, b []byte) {
		if got, err := layoutOf(b); err == nil && (got.count == 0 || got.bitRate() <= 0 || got.from < 0 || got.to > int64(len(b)) || got.from >= got.to) {
			t.Errorf("%+v", got)
		}
	})
}
