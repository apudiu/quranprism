package recitation

import (
	"archive/zip"
	"encoding/binary"
	"errors"
	"io"
	"math"
	"slices"
)

// A zip says twice what is in it: in the directory at its end, which we read, and in a header
// in front of each file, which other programs read. Here both have to say the same, and the
// files have to lie one behind the other from the first byte on. So whoever opens the zip
// sees the same files under the same names as we do.

const (
	zipLocal       = 30 // the header in front of a file, without its name
	zipCentral     = 46 // the same for an entry of the directory
	hasDescriptor  = 1 << 3
	extraName      = 0x7075     // a second name of the same file, in Unicode
	asZip64        = 0xffffffff // instead of a size: it stands somewhere else
	differentInZip = "the zip says two different things about it: make the zip again"
	saveAsPlain    = "it is in the form for more than 4 GB (zip64), which some programs also write for a small one: save it as a plain zip, from files and not from a pipe"
)

// descriptors are how long the record behind a file can be that repeats its sizes. None has
// room for another file.
var descriptors = []int64{12, 16}

// sameTwice says for each file why it is not taken, or nothing. files are those of the
// directory, in its order, and isPlainZip has looked at the end.
func sameTwice(r io.ReaderAt, size int64, files []*zip.File) ([]string, error) {
	u16, u32 := binary.LittleEndian.Uint16, binary.LittleEndian.Uint32
	read := func(at int64, n int) ([]byte, error) {
		b := make([]byte, n)
		if _, err := r.ReadAt(b, at); errors.Is(err, io.EOF) {
			return nil, zipUnreadable("its directory is damaged")
		} else if err != nil {
			return nil, err
		}
		return b, nil
	}
	end, err := read(size-zipEnd, zipEnd)
	if err != nil {
		return nil, err
	}
	begin := int64(u32(end[16:]))
	dir, err := read(begin, int(u32(end[12:])))
	if err != nil {
		return nil, err
	}
	why := make([]string, len(files))
	type place struct{ from, to int64 } // to is without the descriptor
	places := make([]place, len(files))
	described := map[int64]bool{} // by where it begins
	for i, f := range files {
		if len(dir) < zipCentral {
			return nil, zipUnreadable("its directory is damaged")
		}
		c, name, extra := dir[:zipCentral], int(u16(dir[28:])), int(u16(dir[30:]))
		n := zipCentral + name + extra + int(u16(dir[32:]))
		if len(dir) < n {
			return nil, zipUnreadable("its directory is damaged")
		}
		second := dir[zipCentral+name : zipCentral+name+extra]
		dir = dir[n:]
		from := int64(u32(c[42:]))
		if u32(c[20:]) == asZip64 || u32(c[24:]) == asZip64 || from == asZip64 {
			return nil, zipUnreadable(saveAsPlain)
		}
		h, err := read(from, zipLocal)
		if err != nil {
			return nil, err
		}
		if string(h[:4]) != "PK\x03\x04" {
			return nil, zipUnreadable("its directory is damaged")
		}
		if u32(h[18:]) == asZip64 || u32(h[22:]) == asZip64 {
			return nil, zipUnreadable(saveAsPlain)
		}
		rest, err := read(from+zipLocal, int(u16(h[26:]))+int(u16(h[28:])))
		if err != nil {
			return nil, err
		}
		names := int(u16(h[26:]))
		later := f.Flags&hasDescriptor != 0
		same := func(a, b []byte) bool { return u32(a) == u32(b) || later && u32(a) == 0 }
		if string(rest[:names]) != f.Name || u16(h[6:]) != u16(c[8:]) || u16(h[8:]) != u16(c[10:]) ||
			!same(h[14:], c[16:]) || !same(h[18:], c[20:]) || !same(h[22:], c[24:]) ||
			!sameName7075(rest[names:], f.Name) || !sameName7075(second, f.Name) {
			why[i] = differentInZip
		}
		places[i] = place{from, from + zipLocal + int64(len(rest)) + int64(u32(c[20:]))}
		described[from] = later
	}
	if len(dir) != 0 {
		return nil, zipUnreadable("its directory is damaged")
	}
	slices.SortFunc(places, func(a, b place) int { return int(min(1, max(-1, a.from-b.from))) })
	at, before := int64(0), int64(math.MinInt64)
	for _, p := range append(places, place{from: begin}) {
		gap := p.from - at
		if gap != 0 && (gap < 0 || !described[before] || !slices.Contains(descriptors, gap)) {
			return nil, zipUnreadable("its files do not lie one behind the other: make the zip again")
		}
		at, before = p.to, p.from
	}
	return why, nil
}

// sameName7075 looks through the extra fields of a file for another name.
func sameName7075(extra []byte, name string) bool {
	for len(extra) >= 4 {
		kind, n := binary.LittleEndian.Uint16(extra), int(binary.LittleEndian.Uint16(extra[2:]))
		if len(extra) < 4+n {
			return false
		}
		if kind == extraName && (n < 5 || string(extra[9:4+n]) != name) {
			return false
		}
		extra = extra[4+n:]
	}
	return true
}
