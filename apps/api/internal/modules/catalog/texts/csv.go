package texts

import (
	"slices"
	"strconv"
	"strings"
	"time"
)

// The CSV reader of the standard library makes "\n" of "\r\n" inside quotes. That would be a
// change of the text, so this one is ours. It follows RFC 4180 and guesses nothing.
type csvReader struct {
	rest string
	line int
}

// record gives one line of the table and the line of the file it began in.
func (c *csvReader) record() (fields []string, line int, err error) {
	line = c.line
	for {
		field, last, err := c.field()
		if err != nil {
			return nil, line, err
		}
		fields = append(fields, field)
		if last {
			return fields, line, nil
		}
	}
}

func (c *csvReader) field() (field string, last bool, err error) {
	if !strings.HasPrefix(c.rest, `"`) {
		n := strings.IndexAny(c.rest, ",\n\"")
		if n < 0 {
			n = len(c.rest)
		}
		field = c.rest[:n]
		c.rest = c.rest[n:]
		if strings.HasPrefix(c.rest, `"`) {
			return "", false, refuse("not_csv", c.line, "line %d has a quotation mark in the middle of a field without quotation marks", c.line)
		}
		if strings.HasPrefix(c.rest, "\n") || c.rest == "" {
			field = strings.TrimSuffix(field, "\r")
		}
		if strings.Contains(field, "\r") {
			return "", false, refuse("not_csv", c.line, "line %d has a carriage return outside of quotation marks", c.line)
		}
		return field, c.ended(), nil
	}
	began := c.line
	var b strings.Builder
	c.rest = c.rest[1:]
	for {
		n := strings.IndexByte(c.rest, '"')
		if n < 0 {
			return "", false, refuse("not_csv", began, "the quotation mark in line %d is never closed", began)
		}
		b.WriteString(c.rest[:n])
		c.line += strings.Count(c.rest[:n], "\n")
		c.rest = c.rest[n+1:]
		if !strings.HasPrefix(c.rest, `"`) {
			break
		}
		b.WriteByte('"')
		c.rest = c.rest[1:]
	}
	if strings.HasPrefix(c.rest, "\r\n") || c.rest == "\r" {
		c.rest = c.rest[1:]
	}
	if c.rest != "" && c.rest[0] != ',' && c.rest[0] != '\n' {
		return "", false, refuse("not_csv", c.line, "line %d goes on after a closing quotation mark", c.line)
	}
	return b.String(), c.ended(), nil
}

// ended steps over what is behind a field.
func (c *csvReader) ended() (last bool) {
	if c.rest == "" {
		return true
	}
	last = c.rest[0] == '\n'
	if last {
		c.line++
	}
	c.rest = c.rest[1:]
	return last
}

var (
	quranEncHeader = []string{"id", "sura", "aya", "translation", "footnotes"}
	plainHeader    = []string{"surah", "ayah_from", "ayah_to", "text", "notes"}
)

func readCSV(text string) (*File, error) {
	c := &csvReader{rest: text, line: 1}
	f := &File{}
	plain := c.preamble(f)
	fields, line, err := c.record()
	if err != nil {
		return nil, err
	}
	if !plain && strings.HasPrefix(fields[0], "Translation Info:") {
		f.quranEncInfo(fields[0])
		if fields, line, err = c.record(); err != nil {
			return nil, err
		}
	}
	switch {
	case slices.Equal(fields, quranEncHeader) && !plain:
		f.Format = FormatQuranEncCSV
	case slices.Equal(fields, plainHeader):
		f.Format = FormatPlainCSV
	default:
		return nil, refuse("unknown_format", line, "line %d is not a header that we know: it has to be %s (QuranEnc) or %s",
			line, strings.Join(quranEncHeader, ","), strings.Join(plainHeader, ","))
	}
	for c.rest != "" {
		fields, line, err := c.record()
		if err != nil {
			return nil, err
		}
		if len(fields) == 1 && fields[0] == "" {
			continue // an empty line
		}
		if len(fields) != 5 {
			return nil, refuse("not_csv", line, "line %d has %d fields and not 5", line, len(fields))
		}
		if len(f.Rows) == maxRows {
			return nil, tooManyRows(line)
		}
		r := Row{Text: fields[3], Notes: fields[4], Line: line}
		surah, from, to := fields[1], fields[2], fields[2]
		if f.Format == FormatPlainCSV {
			surah, from, to = fields[0], fields[1], fields[2]
			if to == "" {
				to = from
			}
		}
		if r.Key, r.To, err = address(surah, from, to, line); err != nil {
			return nil, err
		}
		f.Rows = append(f.Rows, r)
	}
	return f, nil
}

func address(surah, from, to string, line int) (Key, int16, error) {
	var n [3]int16
	for i, s := range []string{surah, from, to} {
		v, err := strconv.ParseInt(s, 10, 16)
		if err != nil || s[0] == '+' {
			return Key{}, 0, refuse("no_number", line, "line %d has %q where a number of a Surah or an Ayah belongs", line, s)
		}
		n[i] = int16(v)
	}
	return Key{n[0], n[1]}, n[2], nil
}

// preamble reads the lines "# name: value" before the header of our own format.
func (c *csvReader) preamble(f *File) (is bool) {
	for strings.HasPrefix(c.rest, "#") {
		is = true
		line, rest, _ := strings.Cut(c.rest, "\n")
		c.rest = rest
		c.line++
		name, value, _ := strings.Cut(strings.TrimPrefix(line, "#"), ":")
		value = strings.TrimSpace(value)
		switch strings.TrimSpace(name) {
		case "id":
			f.About.ID = value
		case "title":
			f.About.Title = value
		case "language":
			f.About.Language = value
		case "version":
			f.About.Version = value
		case "url":
			f.About.URL = value
		case "released":
			f.About.Released = value
			f.Released, _ = time.Parse(time.DateOnly, value)
		}
	}
	return is
}

func (f *File) quranEncInfo(info string) {
	for line := range strings.Lines(info) {
		line = strings.TrimSpace(strings.TrimPrefix(line, "#"))
		name, value, _ := strings.Cut(line, ":")
		value = strings.TrimSpace(value)
		switch name {
		case "Translation ID":
			f.About.ID = value
		case "Language":
			f.About.Language = value
		case "URL":
			f.About.URL = value
		case "Last update":
			f.setUpdated(value)
		default:
			if value == "" && strings.HasPrefix(line, "Translation of") {
				f.About.Title = line
			}
		}
	}
}
