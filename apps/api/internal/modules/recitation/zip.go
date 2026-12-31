package recitation

import (
	"archive/zip"
	"cmp"
	"compress/flate"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"

	"github.com/google/uuid"
	"golang.org/x/sync/errgroup"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// A zip of a whole Surah (ADM-9). It is taken as strictly as a zip can be read: the plain
// form that every program writes, with one MP3 for each passage of the text and nothing else.
// The names of its files are compared with what they have to be, and never used as paths.

const (
	zipOverhead  = 1 << 20   // of names and headers, for a whole Surah
	zipDirectory = 256 << 10 // 288 names need a tenth of it; more would only fill the memory
	zipEnd       = 22        // the record at the end of a zip that has no comment
	mostProblems = 20        // that one answer names
)

var zipName = regexp.MustCompile(`^([0-9]{3})(?:-([0-9]{3}))?\.mp3$`)

type zipProblems []httperr.FieldProblem

func (p zipProblems) err() error {
	if len(p) == 0 {
		return nil
	}
	return &httperr.E{
		Status: http.StatusUnprocessableEntity, Code: "zip_refused",
		Message: fmt.Sprintf("nothing of this zip was taken, because of %d problems in it", len(p)), Details: p[:min(mostProblems, len(p))],
	}
}

func (p *zipProblems) add(name, format string, a ...any) {
	*p = append(*p, httperr.FieldProblem{Location: name, Message: fmt.Sprintf(format, a...)})
}

func zipUnreadable(why string) error {
	return httperr.New(http.StatusUnprocessableEntity, "zip_unreadable", "this is no zip that can be read here: "+why)
}

// UploadZip takes the files of a whole Surah, all of them or none.
func (s *Service) UploadZip(ctx context.Context, who audit.Actor, reciter uuid.UUID, about AudioZipRequest, body io.Reader) (AudioUploadBatch, error) {
	read, err := s.beforeReceiving(ctx, reciter, about.Surah, about.TextRead)
	if err != nil {
		return AudioUploadBatch{}, err
	}
	limit := int64(zipOverhead)
	for _, p := range read.passages {
		limit += limitOf(p.AyahFrom, p.AyahTo)
	}
	f, err := staff.Receive(body, limit, errZipTooLarge)
	if err != nil {
		return AudioUploadBatch{}, err
	}
	defer func() { _ = f.Close() }()
	disk, err := os.Open(f.Path())
	if err != nil {
		return AudioUploadBatch{}, err
	}
	defer func() { _ = disk.Close() }()
	entries, err := openZip(disk, f.Size, read.passages)
	if err != nil {
		return AudioUploadBatch{}, err
	}
	parts, err := lookAtAll(ctx, entries)
	if err != nil {
		return AudioUploadBatch{}, err
	}
	return s.take(ctx, who, reciter, about.Surah, about.TextRead, parts, map[string]any{"zip_sha256": f.SHA256})
}

type zipEntry struct {
	file     *zip.File
	from, to int16
}

// openZip reads what the zip says of itself, and refuses it unless its names are just those
// of the passages of the Surah. Only the Bismillah may be missing.
func openZip(r io.ReaderAt, size int64, passages []sqlcdb.ListPassagesRow) ([]zipEntry, error) {
	if err := isPlainZip(r, size); err != nil {
		return nil, err
	}
	z, err := zip.NewReader(r, size)
	if err != nil {
		return nil, zipUnreadable("its directory is damaged")
	}
	different, err := sameTwice(r, size, z.File)
	if err != nil {
		return nil, err
	}
	var wrong zipProblems
	var out []zipEntry
	seen := map[int16]bool{}
	for i, f := range z.File {
		name := strconv.Quote(cut(f.Name)) // whoever made the zip chose it
		m := zipName.FindStringSubmatch(f.Name)
		if m == nil {
			wrong.add(name, "only files called 001.mp3, or 002-003.mp3 where the text joins Ayahs, and no folders")
			continue
		}
		e := zipEntry{file: f, from: number(m[1]), to: number(m[1])}
		if m[2] != "" {
			e.to = number(m[2])
		}
		at := slices.IndexFunc(passages, func(p sqlcdb.ListPassagesRow) bool { return p.AyahFrom <= e.from && e.from <= p.AyahTo })
		switch {
		case at < 0 && e.from == 0:
			wrong.add(f.Name, "there is no Bismillah to upload here: Surah 1 and 9 have none, and a translation only where its Reciter reads it and 1:1 stands alone in the text")
		case at < 0:
			wrong.add(f.Name, "this Surah has no such Ayah")
		case fileName(passages[at]) != f.Name:
			wrong.add(f.Name, "for the text that was read, this file has to be %s", fileName(passages[at]))
		case !passages[at].IsRead:
			wrong.add(f.Name, "%s", errNothingRead.Message)
		case seen[e.from]:
			wrong.add(f.Name, "it is there twice")
		default:
			if why := cmp.Or(different[i], plainEntry(f, limitOf(e.from, e.to))); why != "" {
				wrong.add(f.Name, "%s", why)
			}
		}
		seen[e.from] = true
		out = append(out, e)
	}
	for _, p := range passages {
		if p.AyahFrom > 0 && !seen[p.AyahFrom] {
			wrong.add(fileName(p), "it is missing")
		}
	}
	return out, wrong.err()
}

func number(s string) int16 {
	n, _ := strconv.ParseInt(s, 10, 16) // three digits
	return int16(n)
}

func fileName(p sqlcdb.ListPassagesRow) string {
	if p.AyahFrom == p.AyahTo {
		return fmt.Sprintf("%03d.mp3", p.AyahFrom)
	}
	return fmt.Sprintf("%03d-%03d.mp3", p.AyahFrom, p.AyahTo)
}

// isPlainZip looks at the record at the end before anything believes it: one disk, no
// comment, nothing behind it, and a directory of a sane size right in front of it.
func isPlainZip(r io.ReaderAt, size int64) error {
	end := make([]byte, zipEnd)
	if size < zipEnd {
		return zipUnreadable("it has no end")
	}
	if _, err := r.ReadAt(end, size-zipEnd); err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	u16, u32 := binary.LittleEndian.Uint16, binary.LittleEndian.Uint32
	switch {
	case string(end[:4]) != "PK\x05\x06" || u16(end[20:]) != 0:
		return zipUnreadable("it did not arrive whole, or has something behind its end")
	case u16(end[4:]) != 0 || u16(end[6:]) != 0 || u16(end[8:]) != u16(end[10:]):
		return zipUnreadable("it is one of several parts")
	case isZip64(r, size):
		return zipUnreadable(saveAsPlain)
	case int64(u32(end[16:]))+int64(u32(end[12:])) != size-zipEnd: // also for one of more than 4 GB
		return zipUnreadable("its directory is not where it says")
	case u32(end[12:]) > zipDirectory:
		return zipUnreadable("it has too many files")
	}
	return nil
}

// isZip64 sees the record that then stands in front of the end.
func isZip64(r io.ReaderAt, size int64) bool {
	b := make([]byte, 20)
	if size < zipEnd+20 {
		return false
	}
	_, err := r.ReadAt(b, size-zipEnd-20)
	return err == nil && string(b[:4]) == "PK\x06\x07"
}

// plainEntry says why a file in a zip is not taken, or nothing.
func plainEntry(f *zip.File, limit int64) string {
	switch {
	case !f.Mode().IsRegular():
		return "it is a link or a folder, and no file"
	case f.Flags&(1|1<<6|1<<13) != 0:
		return "it has a password"
	case f.Method != zip.Store && f.Method != zip.Deflate:
		return "it is packed in a way that is not read here: use the usual one"
	case f.UncompressedSize64 == 0:
		return "it is empty"
	case f.UncompressedSize64 > uint64(limit):
		return errAudioTooLarge.Message
	case f.CRC32 == 0:
		return "it has no checksum"
	}
	return ""
}

// unpack brings one file to the disk, and takes no byte more than it announced: the package
// zip reads no further.
func unpack(f *zip.File) (*storage.File, error) {
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	out, err := storage.Receive(r, int64(f.UncompressedSize64)) //nolint:gosec // plainEntry has looked at it
	if err != nil {
		return nil, errors.Join(err, r.Close())
	}
	return out, r.Close()
}

// lookAtAll unpacks each file once to see that it is what it should be. Only its fingerprint
// is kept: a Surah unpacked as a whole would take a gigabyte of the disk.
func lookAtAll(ctx context.Context, entries []zipEntry) ([]part, error) {
	parts, problems := make([]part, len(entries)), make([]string, len(entries))
	group, ctx := errgroup.WithContext(ctx)
	group.SetLimit(atOnce)
	for i, e := range entries {
		group.Go(func() error {
			if err := ctx.Err(); err != nil {
				return err
			}
			f, err := unpack(e.file)
			if err == nil {
				defer func() { _ = f.Close() }()
				err = looksRight(f)
			}
			if err != nil {
				problems[i], err = whatIsWrong(err)
				return err
			}
			parts[i] = part{from: e.from, to: e.to, sha: f.SHA256, bytes: f.Size, open: func() (*storage.File, error) { return unpack(e.file) }}
			return nil
		})
	}
	if err := group.Wait(); err != nil {
		return nil, err
	}
	var wrong zipProblems
	for i, p := range problems {
		if p != "" {
			wrong.add(entries[i].file.Name, "%s", p)
		}
	}
	return parts, wrong.err()
}

// whatIsWrong tells what is wrong with a file from what is wrong with us.
func whatIsWrong(err error) (string, error) {
	if no, ok := errors.AsType[*media.Refusal](err); ok {
		return no.Message, nil
	}
	if _, ours := errors.AsType[*fs.PathError](err); ours {
		return "", err
	}
	if _, ok := errors.AsType[flate.CorruptInputError](err); ok || errors.Is(err, zip.ErrChecksum) || errors.Is(err, zip.ErrFormat) || errors.Is(err, io.ErrUnexpectedEOF) {
		return "it is damaged: make the zip again", nil
	}
	return "", err
}
