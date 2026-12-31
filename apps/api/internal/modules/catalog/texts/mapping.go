package texts

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Mapping says which of our Ayahs a publisher's Ayah is, for an Edition that counts them in
// another way (TRA-13). It is a file beside that of the text:
//
//	surah,ayah,standard_surah,standard_from,standard_to
//	2,1,2,1,2
//
// Every Ayah of the publisher and every one of ours is there exactly once. One of theirs may
// be several of ours. Several of theirs for one of ours cannot be written: we would have to
// join two texts, and that would be a text that nobody published.
type Mapping map[Key]Row

var mappingHeader = []string{"surah", "ayah", "standard_surah", "standard_from", "standard_to"}

// MaxMapping is more than any numbering needs.
const MaxMapping = 1 << 20

// ReadMapping reads such a file.
func ReadMapping(raw []byte, q *Quran) (Mapping, error) {
	c := &csvReader{rest: strings.TrimPrefix(string(raw), byteOrderMark), line: 1}
	c.preamble(&File{})
	header, line, err := c.record()
	if err != nil {
		return nil, err
	}
	if !slices.Equal(header, mappingHeader) {
		return nil, refuse("unknown_format", line, "line %d is not the header of a mapping: it has to be %s", line, strings.Join(mappingHeader, ","))
	}
	m := Mapping{}
	var ours []Row
	var bad Refusal
	for c.rest != "" {
		fields, line, err := c.record()
		if err != nil {
			return nil, err
		}
		if len(fields) == 1 && fields[0] == "" {
			continue
		}
		if len(fields) != 5 {
			return nil, refuse("not_csv", line, "line %d has %d fields and not 5", line, len(fields))
		}
		theirs, _, err := address(fields[0], fields[1], fields[1], line)
		if err != nil {
			return nil, err
		}
		k, to, err := address(fields[2], fields[3], fields[4], line)
		if err != nil {
			return nil, err
		}
		if _, twice := m[theirs]; twice {
			bad.add(FileProblem{"twice", line, theirs.String(), fmt.Sprintf("the publisher's %s is there twice", theirs)})
		}
		m[theirs] = Row{Key: k, To: to, Text: "-", Line: line}
		ours = append(ours, m[theirs])
	}
	if err := bad.orNil(); err != nil {
		return nil, err
	}
	_, err = Match(ours, q)
	return m, err
}

// Renumber gives the rows our numbers. A row that the mapping does not know is refused, and
// so is an Ayah of the mapping that the file does not have.
func (m Mapping) Renumber(rows []Row) ([]Row, error) {
	var bad Refusal
	out := make([]Row, 0, len(rows))
	seen := map[Key]bool{}
	for _, r := range rows {
		to, ok := m[r.Key]
		switch {
		case !ok:
			bad.add(FileProblem{"not_mapped", r.Line, r.String(), fmt.Sprintf("the mapping does not say what the publisher's %s is", r.Key)})
			continue
		case r.To != r.Ayah:
			bad.add(FileProblem{"not_mapped", r.Line, r.String(), fmt.Sprintf("%s-%d covers several Ayahs, which cannot be mapped", r.Key, r.To)})
			continue
		}
		seen[r.Key] = true
		r.Key, r.To = to.Key, to.To
		out = append(out, r)
	}
	for _, k := range slices.SortedFunc(maps.Keys(m), Key.compare) {
		if !seen[k] {
			bad.add(FileProblem{"missing", 0, k.String(), fmt.Sprintf("the publisher's %s is in the mapping and not in the file", k)})
		}
	}
	return out, bad.orNil()
}
