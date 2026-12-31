package recitation

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"hash/crc32"
	"io/fs"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// A constraint with another name than here would answer 500 instead of saying what is wrong.
func TestTheConstraintsWithAnAnswerExist(t *testing.T) {
	raw, err := os.ReadFile("../../../migrations/20261231150000_create_recitation.sql")
	if err != nil {
		t.Fatal(err)
	}
	for name := range byConstraint {
		// PostgreSQL makes the names that end in _fkey itself, and the integration tests break those.
		if !strings.HasSuffix(name, "_fkey") && !regexp.MustCompile(`\b`+name+`\b`).Match(raw) {
			t.Errorf("the migration has no %s", name)
		}
	}
}

func passage(from, to int16) sqlcdb.ListPassagesRow {
	return sqlcdb.ListPassagesRow{AyahFrom: from, AyahTo: to, TextSha256: fmt.Sprintf("%064d", from), IsRead: true}
}

// A Surah of five Ayahs with its Bismillah, in which 2 and 3 are joined.
var ofFive = []sqlcdb.ListPassagesRow{passage(0, 0), passage(1, 1), passage(2, 3), passage(4, 4), passage(5, 5)}

type inZip struct {
	name   string
	body   []byte
	change func(*zip.FileHeader)
}

func zipOf(t *testing.T, files ...inZip) []byte {
	t.Helper()
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for _, f := range files {
		h := &zip.FileHeader{Name: f.name, Method: zip.Deflate}
		if f.change != nil {
			f.change(h)
		}
		to, err := w.CreateHeader(h)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.HasSuffix(f.name, "/") {
			if _, err := to.Write(f.body); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func named(names ...string) (out []inZip) {
	for _, n := range names {
		out = append(out, inZip{name: n, body: []byte("sound of " + n)})
	}
	return out
}

func open(b []byte, passages []sqlcdb.ListPassagesRow) ([]zipEntry, error) {
	return openZip(bytes.NewReader(b), int64(len(b)), passages)
}

// said is the code of a refusal and what it names.
func said(err error) string {
	e, ok := errors.AsType[*httperr.E](err)
	if !ok {
		return fmt.Sprint(err)
	}
	out := e.Code
	for _, d := range e.Details {
		out += " " + d.Location
	}
	return out
}

func TestTheNamesInAZip(t *testing.T) {
	whole := named("001.mp3", "002-003.mp3", "004.mp3", "005.mp3")
	for name, files := range map[string][]inZip{
		"without a Bismillah": whole, "with one": append(named("000.mp3"), whole...), "in another order": named("005.mp3", "002-003.mp3", "001.mp3", "004.mp3"),
	} {
		got, err := open(zipOf(t, files...), ofFive)
		if err != nil || len(got) != len(files) {
			t.Errorf("%s: %d files, %v", name, len(got), err)
		}
		for _, e := range got {
			if want := fileName(sqlcdb.ListPassagesRow{AyahFrom: e.from, AyahTo: e.to}); e.file.Name != want {
				t.Errorf("%s: %s counts as %s", name, e.file.Name, want)
			}
		}
	}

	link := inZip{name: "004.mp3", body: []byte("/etc/passwd"), change: func(h *zip.FileHeader) { h.SetMode(fs.ModeSymlink | 0o777) }}
	password := inZip{name: "004.mp3", body: []byte("x"), change: func(h *zip.FileHeader) { h.Flags |= 1 }}
	empty := inZip{name: "004.mp3"}
	but := func(f ...inZip) []inZip { return append(named("001.mp3", "002-003.mp3", "005.mp3"), f...) }
	for want, files := range map[string][]inZip{
		"zip_refused 004.mp3":                             but(),
		"zip_refused 002-003.mp3":                         named("001.mp3", "004.mp3", "005.mp3"),
		"zip_refused 006.mp3":                             append(whole, named("006.mp3")...),
		"zip_refused 002.mp3 003.mp3":                     named("001.mp3", "002.mp3", "003.mp3", "004.mp3", "005.mp3"),
		"zip_refused 001-002.mp3 003.mp3 002-003.mp3":     named("001-002.mp3", "003.mp3", "004.mp3", "005.mp3"),
		"zip_refused 004-005.mp3 005.mp3":                 named("001.mp3", "002-003.mp3", "004-005.mp3"),
		"zip_refused 001.mp3":                             append(whole, named("001.mp3")...),
		`zip_refused "a/004.mp3" 004.mp3`:                 but(named("a/004.mp3")...),
		`zip_refused "../004.mp3" 004.mp3`:                but(named("../004.mp3")...),
		`zip_refused "/004.mp3" 004.mp3`:                  but(named("/004.mp3")...),
		`zip_refused "4.mp3" 004.mp3`:                     but(named("4.mp3")...),
		`zip_refused "004.MP3" 004.mp3`:                   but(named("004.MP3")...),
		`zip_refused "004.zip" 004.mp3`:                   but(named("004.zip")...),
		`zip_refused "004.mp3\n" 004.mp3`:                 but(named("004.mp3\n")...),
		`zip_refused "٠٠٤.mp3" 004.mp3`:                   but(named("٠٠٤.mp3")...),
		`zip_refused "__MACOSX/"`:                         append(whole, inZip{name: "__MACOSX/"}),
		`zip_refused "._001.mp3"`:                         append(whole, named("._001.mp3")...),
		`zip_refused "` + strings.Repeat("a", 60) + "…\"": append(whole, named(strings.Repeat("a", 900))...),
		"zip_refused 001.mp3 002-003.mp3 004.mp3 005.mp3": nil,
	} {
		if _, err := open(zipOf(t, files...), ofFive); said(err) != want {
			t.Errorf("got  %s\nwant %s", said(err), want)
		}
	}
	for name, f := range map[string]inZip{"a link": link, "a password": password, "an empty file": empty} {
		if _, err := open(zipOf(t, but(f)...), ofFive); said(err) != "zip_refused 004.mp3" {
			t.Errorf("%s: %s", name, said(err))
		}
	}
	// Surah 1 and 9 have no Bismillah of their own.
	if _, err := open(zipOf(t, append(named("000.mp3"), whole...)...), ofFive[1:]); said(err) != "zip_refused 000.mp3" {
		t.Errorf("a Bismillah that there is not: %s", said(err))
	}
	unread := append([]sqlcdb.ListPassagesRow{}, ofFive...)
	unread[3].IsRead = false
	if _, err := open(zipOf(t, whole...), unread); said(err) != "zip_refused 004.mp3" {
		t.Errorf("nothing is read there: %s", said(err))
	}
	if _, err := open(zipOf(t, but(inZip{name: "004.mp3", body: make([]byte, perAyah+1)})...), ofFive); said(err) != "zip_refused 004.mp3" {
		t.Errorf("more than 5 MB: %s", said(err))
	}
	if _, err := open(zipOf(t, append(named("001.mp3", "004.mp3", "005.mp3"), inZip{name: "002-003.mp3", body: make([]byte, 2*perAyah)})...), ofFive); err != nil {
		t.Errorf("10 MB for two Ayahs: %s", said(err))
	}
}

// What a zip says at its end is looked at before a library believes it.
func TestAZipThatIsNotPlain(t *testing.T) {
	good := zipOf(t, named("001.mp3", "002-003.mp3", "004.mp3", "005.mp3")...)
	end := len(good) - zipEnd
	changed := func(at int, b ...byte) []byte {
		out := bytes.Clone(good)
		copy(out[end+at:], b)
		return out
	}
	var many bytes.Buffer
	w := zip.NewWriter(&many)
	for i := range 6000 {
		if _, err := w.Create(fmt.Sprintf("%040d", i)); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	for name, b := range map[string][]byte{
		"nothing": {}, "a few bytes": []byte("PK\x05\x06"), "no zip": bytes.Repeat([]byte("sound"), 100),
		"cut off": good[:len(good)-1], "cut in the middle": good[:len(good)/2], "something behind it": append(bytes.Clone(good), 0),
		"something in front": append([]byte("#!/bin/sh\n"), good...), "a comment": changed(20, 1, 0),
		"another disk": changed(4, 1, 0), "more files than on this disk": changed(8, 1, 0),
		"a directory elsewhere": changed(16, 1, 0, 0, 0), "a larger directory": changed(12, 0xff, 0xff, 0, 0), "a directory of the long form": changed(16, 0xff, 0xff, 0xff, 0xff),
		"thousands of files": many.Bytes(),
	} {
		if _, err := open(b, ofFive); said(err) != "zip_unreadable" {
			t.Errorf("%s: %s", name, said(err))
		}
	}
	// The end itself is known by its sign, before anything in it counts.
	if _, err := open(changed(0, 'X'), ofFive); err == nil || !strings.Contains(err.Error(), "did not arrive whole") {
		t.Errorf("an end without its sign: %v", err)
	}
}

// Whatever a file in a zip announces, no byte more is taken, and what comes out has to be what
// went in.
func TestUnpackingTakesNoMoreThanAnnounced(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	body := bytes.Repeat([]byte("sound"), 100_000)
	raw := func(announced uint64, sum uint32, method uint16) *zip.File {
		var b bytes.Buffer
		w := zip.NewWriter(&b)
		h := &zip.FileHeader{Name: "001.mp3", Method: method, UncompressedSize64: announced, CompressedSize64: uint64(len(body)), CRC32: sum}
		to, err := w.CreateRaw(h)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := to.Write(body); err != nil {
			t.Fatal(err)
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		r, err := zip.NewReader(bytes.NewReader(b.Bytes()), int64(b.Len()))
		if err != nil {
			t.Fatal(err)
		}
		return r.File[0]
	}
	size, sum := uint64(len(body)), crc32.ChecksumIEEE(body)
	f, err := unpack(raw(size, sum, zip.Store))
	if err != nil {
		t.Fatal(err)
	}
	if f.Size != int64(size) {
		t.Errorf("%d bytes", f.Size)
	}
	if err := f.Close(); err != nil {
		t.Error(err)
	}
	for name, f := range map[string]*zip.File{
		"less announced":   raw(size-1, sum, zip.Store),
		"more announced":   raw(size+1, sum, zip.Store),
		"another checksum": raw(size, sum+1, zip.Store),
		"not packed so":    raw(size, sum, zip.Deflate),
	} {
		if f, err := unpack(f); err == nil {
			t.Errorf("%s: %d bytes were taken", name, f.Size)
		} else if why, ours := whatIsWrong(err); why != "it is damaged: make the zip again" || ours != nil {
			t.Errorf("%s: %q, %v", name, why, ours)
		}
	}
	if left, err := os.ReadDir(os.TempDir()); err != nil || len(left) > 0 {
		t.Errorf("%d files stay behind, %v", len(left), err)
	}
	if why, err := whatIsWrong(&fs.PathError{Op: "write", Err: errors.New("no space left on device")}); why != "" || err == nil {
		t.Errorf("a full disk is told to be the mistake of whoever uploads: %q", why)
	}
	if why, err := whatIsWrong(errors.New("something else")); why != "" || err == nil {
		t.Errorf("an error that nobody knows: %q", why)
	}
}

func released(day string) pgtype.Timestamptz {
	at, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: at, Valid: true}
}

// S32, S46: without a statement, a recording is only taken when the words were the same all
// the time, and when it is certain that none of the versions is missing.
func TestTheSameWordsSinceTheRecording(t *testing.T) {
	row := func(version, day, words string) sqlcdb.ListTextsForRecordingRow {
		return sqlcdb.ListTextsForRecordingRow{ID: uuid.NewSHA1(uuid.Nil, []byte(version)), Version: version, ReleasedAt: released(day), HasPassed: true, WordsSha256: words}
	}
	one, two, three := row("1", "2020-01-01", "a"), row("2", "2022-01-01", "b"), row("3", "2024-01-01", "b")
	unfinished := row("4", "", "")
	unfinished.HasPassed = false
	begun := unfinished
	begun.Version = ""
	refusedOne := two // it was released, and somebody here refused it
	refusedOne.HasPassed, refusedOne.IsRefused, refusedOne.WordsSha256 = false, true, ""
	refusedOld := row("0", "2018-01-01", "")
	refusedOld.HasPassed, refusedOld.IsRefused = false, true
	// Two of one day: nobody knows which came first.
	sameDay, sameDayOther := row("3.1", "2024-01-01", "b"), row("3.1", "2024-01-01", "c")
	joined := row("4", "2025-01-01", "b, but 2 and 3 joined")
	all := []sqlcdb.ListTextsForRecordingRow{one, two, three}
	texts := func(t ...sqlcdb.ListTextsForRecordingRow) []sqlcdb.ListTextsForRecordingRow { return t }
	most := []string{"1", "2", "3"}
	since := []string{"2", " 3 "}
	for name, c := range map[string]struct {
		texts    []sqlcdb.ListTextsForRecordingRow
		day      string
		named    []string
		readFrom uuid.UUID
		want     string
	}{
		"the same since":                {all, "2023-05-01", since, two.ID, "<nil>"},
		"only the newest":               {all, "2024-06-01", []string{"3"}, three.ID, "<nil>"},
		"another one in force":          {all, "2021-05-01", []string{"1", "2", "3"}, one.ID, "words_changed"},
		"recorded before the first":     {all, "2019-05-01", []string{"1", "2", "3"}, one.ID, "text_version_missing"},
		"on the day of a release":       {all, "2022-01-01", []string{"1", "2", "3"}, one.ID, "words_changed"},
		"one day after a release":       {all, "2022-01-02", most, two.ID, "words_changed"}, // somewhere it is still the day before
		"one day after, the old unsaid": {all, "2022-01-02", since, two.ID, "text_version_not_named"},
		"two days after a release":      {all, "2022-01-03", since, two.ID, "text_version_not_named"},
		"three days after a release":    {all, "2022-01-04", since, two.ID, "<nil>"},
		"refused, and in force then":    {texts(one, refusedOne, three), "2023-05-01", []string{"1", "3"}, one.ID, "text_version_missing"},
		"refused, and released since":   {texts(one, refusedOne, three), "2021-05-01", []string{"1", "3"}, one.ID, "text_version_missing"},
		"refused, and named":            {texts(one, refusedOne, three), "2021-05-01", most, one.ID, "text_version_missing"},
		"refused, and long replaced":    {texts(refusedOld, one, two, three), "2023-05-01", since, two.ID, "<nil>"},
		"refused, replaced, and named":  {texts(refusedOld, one, two, three), "2023-05-01", []string{"0", "2", "3"}, two.ID, "text_version_missing"},
		"two of one day":                {texts(one, two, three, sameDay), "2024-06-01", []string{"3", "3.1"}, three.ID, "<nil>"},
		"two of one day, turned round":  {texts(one, two, sameDay, three), "2024-06-01", []string{"3", "3.1"}, three.ID, "<nil>"},
		"two of one day, one named":     {texts(one, two, sameDay, three), "2024-06-01", []string{"3"}, three.ID, "text_version_not_named"},
		"two of one day that differ":    {texts(one, two, three, sameDayOther), "2024-06-01", []string{"3", "3.1"}, three.ID, "words_changed"},
		"the same, turned round":        {texts(one, two, sameDayOther, three), "2024-06-01", []string{"3", "3.1"}, three.ID, "words_changed"},
		"an older one of two of a day":  {texts(sameDayOther, three, joined), "2025-06-01", []string{"3", "4"}, joined.ID, "text_version_not_named"},
		"joined otherwise":              {append(all[:3:3], joined), "2024-06-01", []string{"3", "4"}, three.ID, "words_changed"},
		"an import that just began":     {append(all[:3:3], begun), "2023-05-01", since, two.ID, "text_version_missing"},
		"the first one on its own day":  {all[:1], "2020-01-01", []string{"1"}, one.ID, "text_version_missing"},
		"one that we do not have":       {all, "2023-05-01", []string{"2", "2.5", "3"}, two.ID, "text_version_missing"},
		"one that is still imported":    {append(all[:3:3], unfinished), "2023-05-01", since, two.ID, "text_version_missing"},
		"one that nobody named":         {all, "2023-05-01", []string{"2"}, two.ID, "text_version_not_named"},
		"none named":                    {all, "2023-05-01", nil, two.ID, "text_version_not_named"},
		"read from an older one":        {all, "2023-05-01", since, one.ID, "validation_failed"},
		"read from one that came later": {all, "2023-05-01", since, three.ID, "validation_failed"},
		"no version at all":             {nil, "2023-05-01", nil, one.ID, "text_version_missing"},
	} {
		if got := said(sameSince(c.texts, released(c.day).Time, c.named, c.readFrom)); got != c.want {
			t.Errorf("%s: %s, want %s", name, got, c.want)
		}
	}
	for want, c := range map[string][]sqlcdb.ListTextsForRecordingRow{
		`"2", which was refused here`: {one, refusedOne, three}, "whose import has just begun": append(all[:3:3], begun), `"4", whose import is not finished`: append(all[:3:3], unfinished),
	} {
		if err := sameSince(c, released("2021-05-01").Time, []string{"1", "3"}, one.ID); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("not told: %s, but %v", want, err)
		}
	}
	err := sameSince(all, released("2023-05-01").Time, []string{strings.Repeat("x", 500)}, two.ID)
	if e, _ := errors.AsType[*httperr.E](err); e == nil || len(e.Message) > 300 || !strings.Contains(e.Message, "xxx…") {
		t.Errorf("what somebody sent is repeated at its full length: %v", err)
	}
}

func TestAddingUpASurah(t *testing.T) {
	there := pgtype.UUID{Valid: true}
	state := func(s string) *string { return &s }
	got := standings([]sqlcdb.ListRecordingRow{
		{SurahID: 1, AyahFrom: 1, AyahTo: 1, FileID: there, UploadState: state(accepted)},
		{SurahID: 1, AyahFrom: 2, AyahTo: 3},
		{SurahID: 1, AyahFrom: 4, AyahTo: 4, UploadState: state(waiting)},
		{SurahID: 1, AyahFrom: 5, AyahTo: 5, FileID: there, UploadState: state(refused)},
		{SurahID: 1, AyahFrom: 6, AyahTo: 6, UploadState: state(measured)},
		{SurahID: 2, AyahFrom: 0, AyahTo: 0, FileID: there},
		{SurahID: 2, AyahFrom: 1, AyahTo: 2, UploadState: state("discarded")},
		{SurahID: 3, AyahFrom: 0, AyahTo: 0, UploadState: state(storing)},
	})
	for i, want := range []string{
		"{1 5 2 [{2 4} {6 6}] none 2 1 0 false}", "{2 1 0 [{1 2}] present 0 0 0 false}", "{3 0 0 [] missing 0 0 0 false}",
	} {
		if s := fmt.Sprint(got[i]); s != want {
			t.Errorf("got %s, want %s", s, want)
		}
	}
	if len(got) != 114 || got[113].Surah != 114 {
		t.Errorf("%d Surahs", len(got))
	}
}

func TestTheNarratorDoesNotCheckThemselves(t *testing.T) {
	for name, want := range map[string]bool{"Amina Example": true, "amina  example": true, " AMINA EXAMPLE ": true, "Amin Example": false, "": false} {
		if sameName("Amina Example", name) != want {
			t.Errorf("%q", name)
		}
	}
	for a, b := range map[string]string{
		"Amina Example": "Amina Example.", "A. Example": "A Example", "Amina\u200b Example": "\u202eAmina\u00a0Example", "Amina O'Example": "amina o’example",
		"Amina-Maria Example": "AminaMaria Example", "José Example": "Jose\u0301 Example", "Straße": "STRASSE", "Ａｍｉｎａ": "amina", "\ufeffأمينة": "أمينة\ufe0f",
	} {
		if !sameName(a, b) {
			t.Errorf("%q and %q are the same name", a, b)
		}
	}
	for a, b := range map[string]string{"José": "Jose", "أمينة": "أمين", "আমিনা": "আমিন", "Amina 1": "Amina 2", "...": "...", "\u200b": ""} {
		if sameName(a, b) {
			t.Errorf("%q and %q are not the same name", a, b)
		}
	}
}
