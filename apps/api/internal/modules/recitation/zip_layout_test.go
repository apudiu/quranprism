package recitation

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"slices"
	"strings"
	"testing"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// second is an extra field that gives a file another name (0x7075).
func second(name string) []byte {
	b := binary.LittleEndian.AppendUint16(nil, 0x7075)
	b = binary.LittleEndian.AppendUint16(b, uint16(5+len(name))) //nolint:gosec // a short one
	return append(append(b, 1, 0, 0, 0, 0), name...)
}

// Whoever opens the zip has to see the same files under the same names as we do: other
// programs read the header in front of a file, and not the directory at the end.
func TestAZipThatSaysTwoThings(t *testing.T) {
	names := []string{"001.mp3", "002-003.mp3", "004.mp3", "005.mp3"}
	good := zipOf(t, named(names...)...)
	stored := named(names...)
	for i := range stored {
		stored[i].change = func(h *zip.FileHeader) { h.Method = zip.Store }
	}
	twoNames := named(names...)
	twoNames[2].change = func(h *zip.FileHeader) { h.Extra = second("004.mp3") }
	other := named(names...)
	other[2].change = func(h *zip.FileHeader) { h.Extra = second("005.mp3") }
	broken := named(names...)
	broken[2].change = func(h *zip.FileHeader) { h.Extra = []byte{0x75, 0x70, 200, 0, 1} }
	short := named(names...)
	short[2].change = func(h *zip.FileHeader) { h.Extra = []byte{0x75, 0x70, 2, 0, 1, 0} }

	// Where the header of a file is, in front of it and in the directory.
	local := func(b []byte, i int) int { return nth(t, b, "PK\x03\x04", i) }
	central := func(b []byte, i int) int { return nth(t, b, "PK\x01\x02", i) }
	change := func(b []byte, at int, to string) []byte {
		b = bytes.Clone(b)
		copy(b[at:], to)
		return b
	}
	swapped := change(change(good, local(good, 2)+zipLocal, "005.mp3"), local(good, 3)+zipLocal, "004.mp3")
	both := zipOf(t, twoNames...)
	shared := bytes.Clone(good)
	copy(shared[central(good, 3)+42:central(good, 3)+46], shared[central(good, 2)+42:central(good, 2)+46])

	// A file that the directory does not name, which a program that reads from the front finds.
	hidden := bytes.Clone(good)
	from, to := central(good, 2), central(good, 3)
	hidden = slices.Delete(hidden, from, to)
	end := len(hidden) - zipEnd
	hidden[end+8], hidden[end+10] = 3, 3
	binary.LittleEndian.PutUint32(hidden[end+12:], binary.LittleEndian.Uint32(hidden[end+12:])-uint32(to-from)) //nolint:gosec // both are small

	var moved bytes.Buffer
	moved.WriteString("#!/bin/sh\n")
	w := zip.NewWriter(&moved)
	w.SetOffset(10)
	for _, n := range names {
		if _, err := w.Create(n); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}

	// One file inside another, to its last byte: nothing is left over, and nothing is missing.
	raw := func(name string, body []byte) []byte {
		var b bytes.Buffer
		w := zip.NewWriter(&b)
		to, err := w.CreateRaw(&zip.FileHeader{Name: name, CRC32: crc32.ChecksumIEEE(body), CompressedSize64: uint64(len(body)), UncompressedSize64: uint64(len(body))})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := to.Write(body); err != nil {
			t.Fatal(err)
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		return b.Bytes()
	}
	split := func(b []byte) (file, entry []byte) { return b[:central(b, 0)], b[central(b, 0) : len(b)-zipEnd] }
	var files, entries []byte
	count := 0
	enter := func(file, entry []byte, at int) {
		binary.LittleEndian.PutUint32(entry[42:], uint32(at)) //nolint:gosec // small
		files, entries, count = append(files, file...), append(entries, entry...), count+1
	}
	inner, innerEntry := split(raw("004.mp3", []byte("sound of 004")))
	outer, outerEntry := split(raw("002-003.mp3", append([]byte("sound"), inner...)))
	one, oneEntry := split(raw("001.mp3", []byte("sound of 001")))
	last, lastEntry := split(raw("005.mp3", []byte("sound of 005")))
	enter(one, oneEntry, 0)
	enter(outer, outerEntry, len(files))
	enter(nil, innerEntry, len(files)-len(inner))
	enter(last, lastEntry, len(files))
	nested := append(append(bytes.Clone(files), entries...), good[len(good)-zipEnd:]...)
	binary.LittleEndian.PutUint32(nested[len(nested)-zipEnd+12:], uint32(len(entries))) //nolint:gosec // small
	binary.LittleEndian.PutUint32(nested[len(nested)-zipEnd+16:], uint32(len(files)))   //nolint:gosec // small
	if z, err := zip.NewReader(bytes.NewReader(nested), int64(len(nested))); err != nil || len(z.File) != count {
		t.Fatalf("this proves nothing: %v", err)
	}

	for name, c := range map[string]struct {
		zip  []byte
		want string
	}{
		"a file inside another one":          {nested, "zip_unreadable"},
		"as it should be":                    {good, "<nil>"},
		"not packed":                         {zipOf(t, stored...), "<nil>"},
		"a second name that is the same":     {both, "<nil>"},
		"two names swapped in front":         {swapped, "zip_refused 004.mp3 005.mp3"},
		"another way of packing in front":    {change(good, local(good, 2)+8, "\x00"), "zip_refused 004.mp3"},
		"other flags in front":               {change(good, local(good, 2)+6, "\x00"), "zip_refused 004.mp3"},
		"another checksum in front":          {change(good, local(good, 2)+14, "\x01"), "zip_refused 004.mp3"},
		"another packed size in front":       {change(good, local(good, 2)+18, "\x01"), "zip_refused 004.mp3"},
		"another size in front":              {change(good, local(good, 2)+22, "\x01"), "zip_refused 004.mp3"},
		"another name as a second one":       {zipOf(t, other...), "zip_refused 004.mp3"},
		"the same, only in front":            {change(both, bytes.Index(both, second("004.mp3"))+9, "005"), "zip_refused 004.mp3"},
		"the same, only in the directory":    {change(both, bytes.LastIndex(both, second("004.mp3"))+9, "005"), "zip_refused 004.mp3"},
		"a second name that is cut off":      {zipOf(t, broken...), "zip_refused 004.mp3"},
		"a second name of nothing":           {zipOf(t, short...), "zip_refused 004.mp3"},
		"two entries for the same bytes":     {shared, "zip_unreadable"},
		"a file that is in no directory":     {hidden, "zip_unreadable"},
		"something in front, well counted":   {moved.Bytes(), "zip_unreadable"},
		"an entry that begins in a file":     {change(good, central(good, 2)+42, "\x05"), "zip_unreadable"},
		"an entry that begins behind it all": {change(good, central(good, 2)+42, "\xff\xff\xff\x7f"), "zip_unreadable"},
	} {
		if _, err := open(c.zip, ofFive); said(err) != c.want {
			t.Errorf("%s: %s, want %s", name, said(err), c.want)
		}
	}

	// Whoever gets this has to know what to do about it: `zip -fz`, or zip out of a pipe.
	long := zip64Of(good)
	for name, b := range map[string][]byte{
		"the end": long, "a size in front": change(good, local(good, 1)+18, "\xff\xff\xff\xff"), "a size in the directory": change(good, central(good, 1)+20, "\xff\xff\xff\xff"),
	} {
		_, err := open(b, ofFive)
		if e, _ := errors.AsType[*httperr.E](err); e == nil || !strings.Contains(e.Message, "plain zip") {
			t.Errorf("zip64 in %s: %v", name, err)
		}
	}
}

func nth(t *testing.T, b []byte, sign string, n int) int {
	t.Helper()
	at := -1
	for range n + 1 {
		next := bytes.Index(b[at+1:], []byte(sign))
		if next < 0 {
			t.Fatalf("no %q", sign)
		}
		at += 1 + next
	}
	return at
}

// zip64Of puts the long end between the directory and the usual one, as programs do that did
// not know the size when they began.
func zip64Of(b []byte) []byte {
	le, end := binary.LittleEndian, b[len(b)-zipEnd:]
	at := uint64(len(b) - zipEnd) //nolint:gosec // never below 0
	out := append(bytes.Clone(b[:at]), "PK\x06\x06"...)
	out = le.AppendUint64(out, 44)
	out = append(out, 45, 0, 45, 0, 0, 0, 0, 0, 0, 0, 0, 0)
	out = le.AppendUint64(out, uint64(le.Uint16(end[8:])))
	out = le.AppendUint64(out, uint64(le.Uint16(end[10:])))
	out = le.AppendUint64(out, uint64(le.Uint32(end[12:])))
	out = le.AppendUint64(out, uint64(le.Uint32(end[16:])))
	out = append(out, "PK\x06\x07\x00\x00\x00\x00"...)
	out = le.AppendUint64(out, at)
	return append(append(out, 1, 0, 0, 0), end...)
}
