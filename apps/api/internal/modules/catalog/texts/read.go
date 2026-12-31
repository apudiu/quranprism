package texts

import (
	"bytes"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// The limits of a file. The largest real ones have 6,236 rows and three megabytes.
const (
	MaxFile = 20 << 20
	maxRows = 10_000
	maxText = 60_000 // bytes for one Ayah, and as many for its notes
	// maxProblems are named. More of them do not help anybody.
	maxProblems = 100
)

// The formats that are understood.
const (
	FormatQuranEncCSV = "quranenc_csv"
	FormatQuranEncXML = "quranenc_xml"
	FormatPlainCSV    = "plain_csv"
)

// Row is one Ayah as it stands in the file, or several where the file says so itself.
type Row struct {
	Key
	To    int16
	Text  string
	Notes string
	Line  int
}

// AboutFile is what a file says of itself. Nobody has checked it.
type AboutFile struct {
	ID       string `json:"id,omitempty" doc:"What the publisher calls the text."`
	Title    string `json:"title,omitempty"`
	Language string `json:"language,omitempty" doc:"A tag, or an English name."`
	Version  string `json:"version,omitempty"`
	Released string `json:"released,omitempty" doc:"As the file writes it."`
	URL      string `json:"url,omitempty"`
}

// File is what was read.
type File struct {
	Format   string
	About    AboutFile
	Released time.Time // zero when the file does not say it
	Rows     []Row
}

// FileProblem says why a file is refused, and where.
type FileProblem struct {
	Code    string `json:"code"`
	Line    int    `json:"line,omitempty"`
	Ayah    string `json:"ayah,omitempty" example:"2:255"`
	Message string `json:"message"`
}

// Refusal is a file that cannot be taken. It names the places, or the first of them.
type Refusal struct {
	Problems []FileProblem
	Count    int
}

func (r *Refusal) Error() string {
	return fmt.Sprintf("texts: the file is refused, %d problems, the first: %s", r.Count, r.Problems[0].Message)
}

func (r *Refusal) add(p FileProblem) {
	if r.Count++; len(r.Problems) < maxProblems {
		r.Problems = append(r.Problems, p)
	}
}

func (r *Refusal) orNil() error {
	if r.Count == 0 {
		return nil
	}
	return r
}

func refuse(code string, line int, format string, args ...any) *Refusal {
	for i, a := range args {
		switch a := a.(type) {
		case string:
			args[i] = shortened(a)
		case error:
			args[i] = shortened(a.Error())
		}
	}
	return &Refusal{Problems: []FileProblem{{Code: code, Line: line, Message: fmt.Sprintf(format, args...)}}, Count: 1}
}

// maxRepeated is how much of anything in a file is said back, in characters. A file can have
// megabytes where a number belongs.
const maxRepeated = 200

// shortened cuts what is repeated from a file, and says so.
func shortened(s string) string {
	if len(s) <= maxRepeated { // bytes: there cannot be more characters
		return s
	}
	n := 0
	for at := range s {
		if n++; n > maxRepeated {
			return s[:at] + fmt.Sprintf("… (cut, %d characters)", utf8.RuneCountInString(s))
		}
	}
	return s
}

// atMost cuts what a file says of itself. Its id and its version are compared with those of
// others, so they are not cut but refused.
func (a *AboutFile) atMost() error {
	for name, s := range map[string]string{"id": a.ID, "version": a.Version} {
		if utf8.RuneCountInString(s) > maxRepeated {
			return refuse("field_too_long", 1, "the %s of the file has %d characters, and may have %d", name, utf8.RuneCountInString(s), maxRepeated)
		}
	}
	for _, s := range []*string{&a.Title, &a.Language, &a.Released, &a.URL} {
		*s = shortened(*s)
	}
	return nil
}

const byteOrderMark = "\uFEFF"

// Read understands what stands around the text. The texts themselves come out as they are.
func Read(raw []byte) (*File, error) {
	if len(raw) > MaxFile {
		return nil, refuse("too_large", 0, "a file may have %d MB at most", MaxFile>>20)
	}
	if bytes.HasPrefix(raw, []byte{0xFF, 0xFE}) || bytes.HasPrefix(raw, []byte{0xFE, 0xFF}) {
		return nil, refuse("not_utf8", 1, "the file is in UTF-16: it has to be saved as UTF-8 by its publisher")
	}
	line := 1
	for at := 0; at < len(raw); {
		r, n := utf8.DecodeRune(raw[at:])
		switch {
		case r == utf8.RuneError && n == 1:
			return nil, refuse("not_utf8", line, "line %d is not UTF-8", line)
		case r == 0:
			return nil, refuse("not_utf8", line, "line %d has a NUL, which no text has", line)
		case r == '\n':
			line++
		}
		at += n
	}
	text := strings.TrimPrefix(string(raw), byteOrderMark)
	var f *File
	var err error
	if strings.HasPrefix(strings.TrimLeft(text, " \t\r\n"), "<") {
		f, err = readXML(text)
	} else {
		f, err = readCSV(text)
	}
	if err != nil {
		return nil, err
	}
	if err := f.About.atMost(); err != nil {
		return nil, err
	}
	var long Refusal
	for _, r := range f.Rows {
		if len(r.Text) > maxText || len(r.Notes) > maxText {
			long.add(FileProblem{"text_too_long", r.Line, r.String(), fmt.Sprintf("%s is longer than %d bytes", r.Key, maxText)})
		}
	}
	return f, long.orNil()
}

func tooManyRows(line int) *Refusal {
	return refuse("too_many_rows", line, "the file has more than %d rows", maxRows)
}

// "2026-12-09 15:13:22 (v1.0.22-csv.1)": when it was changed, the version, and what the
// publisher counts for the kind of file.
var updated = regexp.MustCompile(`^\s*(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}:\d{2})?)(?:\s*\(v([^()\s]+?)(?:-(?:csv|xml)\.\d+)?\))?\s*$`)

func (f *File) setUpdated(s string) {
	f.About.Released = strings.TrimSpace(s)
	m := updated.FindStringSubmatch(s)
	if m == nil {
		return
	}
	f.About.Version = m[2]
	for _, layout := range []string{time.DateTime, time.DateOnly} {
		if t, err := time.Parse(layout, m[1]); err == nil {
			f.Released = t
			return
		}
	}
}

// Quran is what the texts are matched with: how many Ayahs a Surah has, and the Arabic, to
// tell a mistake from words that are repeated in the Quran itself.
type Quran struct {
	arabic map[Key]string
	length [115]int16
	keys   []Key
}

// NewQuran takes the Ayahs in their order.
func NewQuran(keys []Key, arabic []string) *Quran {
	q := &Quran{arabic: make(map[Key]string, len(keys)), keys: keys}
	for i, k := range keys {
		q.arabic[k] = arabic[i]
		q.length[k.Surah] = max(q.length[k.Surah], k.Ayah)
	}
	return q
}

func (q *Quran) has(k Key) bool { _, ok := q.arabic[k]; return ok }

// Count is how many Ayahs there are.
func (q *Quran) Count() int { return len(q.keys) }

// Match puts the rows into the order of the Quran, by their Surah and Ayah and by nothing
// else (TRA-13). Every Ayah has to be there once and to say something: a gap is refused,
// because nobody may fill it.
func Match(rows []Row, q *Quran) ([]Row, error) {
	var bad Refusal
	at := make(map[Key]int, len(rows)) // the row that has an Ayah
	first := make(map[Key]int, len(rows))
	for i, r := range rows {
		if !q.has(r.Key) || !q.has(Key{r.Surah, r.To}) || r.To < r.Ayah {
			name := r.String()
			if r.To != r.Ayah {
				name = fmt.Sprintf("%s-%d", name, r.To)
			}
			bad.add(FileProblem{"unknown_ayah", r.Line, name, "there is no Ayah " + name})
			continue
		}
		if !visible(r.Text) {
			bad.add(FileProblem{"blank", r.Line, r.String(), r.String() + " has no text"})
		}
		first[r.Key] = i
		for a := r.Ayah; a <= r.To; a++ {
			k := Key{r.Surah, a}
			if before, twice := at[k]; twice {
				bad.add(FileProblem{"twice", r.Line, k.String(), fmt.Sprintf("%s is there twice, first in line %d", k, rows[before].Line)})
				continue
			}
			at[k] = i
		}
	}
	out := make([]Row, 0, len(rows))
	for _, k := range q.keys {
		if _, ok := at[k]; !ok {
			bad.add(FileProblem{"missing", 0, k.String(), k.String() + " is missing"})
		}
		if i, ok := first[k]; ok {
			out = append(out, rows[i])
		}
	}
	return out, bad.orNil()
}
