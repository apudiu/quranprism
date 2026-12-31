package media

import (
	"bytes"
	"encoding/binary"
	"net/http"
	"strconv"
	"strings"
)

// Publishers put titles and a cover into their files. None of it is heard, and a file
// stays as it was delivered (REC-11), so it passes, and staff are told. But it is read
// here, so that nobody finds later what else was in a file that we hand to everybody.

// Picture is the cover that lies in a file.
type Picture struct {
	Type string // image/jpeg, image/png, image/gif or image/webp, by its content
	Data []byte
}

// tags are what was found around the sound of a file.
type tags struct {
	bytes    int64
	pictures []Picture
	unusable bool // there is a picture that nobody can look at
	object   bool // there is a file of another kind
}

func (t *tags) refusal() error {
	switch {
	case t.object:
		return refuse("embedded_file", "another file is hidden in its tags. Remove it with a tag editor, or ask the source for a clean file")
	case t.unusable:
		return refuse("cover_unusable", "the picture in it cannot be shown for a check. Only JPEG, PNG, GIF and WebP can. Remove or replace it")
	case len(t.pictures) > 1:
		return refuse("two_pictures", "there is more than one picture in it. Leave the cover only, or none")
	}
	return nil
}

func (t *tags) addPicture(data []byte) {
	switch kind := http.DetectContentType(data); kind { // what it says of itself is worth nothing
	case "image/jpeg", "image/png", "image/gif", "image/webp":
		t.pictures = append(t.pictures, Picture{Type: kind, Data: bytes.Clone(data)})
	default:
		t.unusable = true
	}
}

// front takes the tags, and the zeros that some programs leave behind them, off the
// beginning of b. more says that b ends inside of them.
func (t *tags) front(b []byte) (n int, more bool) {
	for {
		rest := b[n:]
		size := 0
		switch {
		case bytes.HasPrefix(rest, []byte("ID3")) && len(rest) >= 10:
			size = id3Size(rest)
			if size <= len(rest) {
				t.id3(rest[:size])
			}
		case bytes.HasPrefix(rest, []byte("APETAGEX")) && len(rest) >= 32:
			size = 32 + int(binary.LittleEndian.Uint32(rest[12:]))
			if size <= len(rest) {
				t.ape(rest[32:size])
			}
		case bytes.HasPrefix(rest, []byte("TAG+")):
			size = 227
		case bytes.HasPrefix(rest, []byte("TAG")):
			size = 128
		case bytes.HasPrefix(rest, []byte("LYRICSBEGIN")):
			end := max(bytes.Index(rest, []byte("LYRICS200")), bytes.Index(rest, []byte("LYRICSEND")))
			if end < 0 {
				return n, true
			}
			size = end + 9
		default:
			size = len(rest) - len(bytes.TrimLeft(rest, "\x00"))
			if size == 0 {
				return n, false
			}
		}
		if size > len(rest) {
			return n, true
		}
		n += size
		t.bytes += int64(size)
	}
}

// back takes the tags off the end of b and returns how much is left.
func (t *tags) back(b []byte) int {
	for {
		size := 0
		n := len(b)
		switch {
		case n >= 128 && string(b[n-128:n-125]) == "TAG":
			size = 128
		case n >= 227 && string(b[n-227:n-223]) == "TAG+":
			size = 227
		case n >= 32 && string(b[n-32:n-24]) == "APETAGEX":
			size = int(binary.LittleEndian.Uint32(b[n-20:]))
			if size < 32 || size > n {
				return n
			}
			t.ape(b[n-size : n-32])
			if binary.LittleEndian.Uint32(b[n-12:])>>31 == 1 && size+32 <= n {
				size += 32
			}
		case n >= 15 && string(b[n-9:]) == "LYRICS200":
			said, err := strconv.Atoi(string(b[n-15 : n-9]))
			if size = said + 15; err != nil || said < 0 || size > n || !bytes.HasPrefix(b[n-size:], []byte("LYRICSBEGIN")) {
				return n
			}
		case n >= 9 && string(b[n-9:]) == "LYRICSEND":
			begin := bytes.LastIndex(b, []byte("LYRICSBEGIN"))
			if begin < 0 {
				return n
			}
			size = n - begin
		case n >= 20 && string(b[n-10:n-7]) == "3DI":
			size = 20 + syncsafe(b[n-4:])
			if size > n || string(b[n-size:n-size+3]) != "ID3" {
				return n
			}
			t.id3(b[n-size:])
		default:
			return n
		}
		b = b[:n-size]
		t.bytes += int64(size)
	}
}

// ape reads the items of an APE tag.
func (t *tags) ape(b []byte) {
	for len(b) > 8 {
		size := int(binary.LittleEndian.Uint32(b))
		key, value, ok := bytes.Cut(b[8:], []byte{0})
		if !ok || size > len(value) {
			return
		}
		if strings.HasPrefix(strings.ToLower(string(key)), "cover art") {
			_, data, _ := bytes.Cut(value[:size], []byte{0}) // behind the name of a file
			t.addPicture(data)
		}
		b = value[size:]
	}
}

func syncsafe(b []byte) int {
	return int(b[0]&0x7f)<<21 | int(b[1]&0x7f)<<14 | int(b[2]&0x7f)<<7 | int(b[3]&0x7f)
}

// id3Size is the length of a whole ID3v2 tag.
func id3Size(b []byte) int {
	n := 10 + syncsafe(b[6:])
	if b[5]&0x10 != 0 {
		n += 10 // the same again at its end
	}
	return n
}

// id3 looks through a whole ID3v2 tag of version 2.2, 2.3 or 2.4.
func (t *tags) id3(b []byte) {
	version, flags := b[3], b[5]
	b = b[10:min(len(b), 10+syncsafe(b[6:]))]
	// A zero after each 0xff keeps old players from taking it for sound.
	spread := flags&0x80 != 0
	if spread && version < 4 {
		b = gather(b)
	}
	if flags&0x40 != 0 && version > 2 && len(b) >= 4 { // a header more
		n := syncsafe(b)
		if version == 3 {
			n = 4 + int(binary.BigEndian.Uint32(b))
		}
		b = b[min(max(n, 0), len(b)):]
	}
	head, name := 10, 4
	if version == 2 {
		head, name = 6, 3
	}
	for len(b) >= head && isName(b[:name]) {
		size := frameSize(b, version)
		if size > len(b)-head {
			size = len(b) - head
		}
		data := b[head : head+size]
		id := string(b[:name])
		switch id {
		case "GEOB", "GEO":
			t.object = true
		case "APIC", "PIC":
			if version > 2 {
				var ok bool
				if data, ok = unpack(data, version, b[9], spread); !ok {
					t.unusable = true
					break
				}
			}
			t.addPicture(pictureData(data, version))
		}
		b = b[head+size:]
	}
}

func isName(b []byte) bool {
	for _, c := range b {
		if (c < 'A' || c > 'Z') && (c < '0' || c > '9') {
			return false
		}
	}
	return true
}

func frameSize(b []byte, version byte) int {
	switch version {
	case 2:
		return int(b[3])<<16 | int(b[4])<<8 | int(b[5])
	case 3:
		return int(binary.BigEndian.Uint32(b[4:]))
	}
	// Some programs write the size of version 2.4 like that of 2.3. Where the next frame
	// begins tells which it is.
	size, plain := syncsafe(b[4:]), int(binary.BigEndian.Uint32(b[4:]))
	if size != plain && !endsWell(b, size) && endsWell(b, plain) {
		return plain
	}
	return size
}

func endsWell(b []byte, size int) bool {
	next := 10 + size
	return next == len(b) || next+4 <= len(b) && (b[next] == 0 || isName(b[next:next+4]))
}

// unpack takes off what stands in front of the content of a frame. It is false for a
// frame that is compressed or encrypted.
func unpack(data []byte, version, flags byte, spread bool) ([]byte, bool) {
	skip := 0
	if version == 3 {
		if flags&0xc0 != 0 {
			return nil, false
		}
		if flags&0x20 != 0 {
			skip = 1
		}
		return data[min(skip, len(data)):], true
	}
	if flags&0x0c != 0 {
		return nil, false
	}
	if flags&0x40 != 0 {
		skip++
	}
	if flags&0x01 != 0 {
		skip += 4
	}
	data = data[min(skip, len(data)):]
	if flags&0x02 != 0 || spread {
		data = gather(data)
	}
	return data, true
}

func gather(b []byte) []byte { return bytes.ReplaceAll(b, []byte{0xff, 0}, []byte{0xff}) }

// pictureData skips the encoding, the type and the description in front of a picture.
func pictureData(b []byte, version byte) []byte {
	if len(b) < 6 {
		return nil
	}
	encoding := b[0]
	if version == 2 {
		b = b[4:]
	} else {
		_, after, ok := bytes.Cut(b[1:], []byte{0})
		if !ok {
			return nil
		}
		b = after
	}
	if len(b) == 0 {
		return nil
	}
	b = b[1:]                           // what it shows
	if encoding == 1 || encoding == 2 { // UTF-16, which ends with two zeros
		for i := 0; i+1 < len(b); i += 2 {
			if b[i] == 0 && b[i+1] == 0 {
				return b[i+2:]
			}
		}
		return nil
	}
	_, data, _ := bytes.Cut(b, []byte{0})
	return data
}
