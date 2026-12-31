package texts

import (
	"encoding/xml"
	"errors"
	"io"
	"slices"
	"strings"
)

// readXML reads the XML of QuranEnc. In XML a line end is one line feed, whatever the file
// has: that is what XML itself says, and the one thing that a text gets from it.
//
// Every element has its place, and what is not foreseen is refused, so that nothing of a text
// is left out unseen.
func readXML(text string) (*File, error) {
	d := xml.NewDecoder(strings.NewReader(text))
	line := func() int { n, _ := d.InputPos(); return n }
	f := &File{Format: FormatQuranEncXML}
	var path []string
	var row Row
	var content strings.Builder
	var had []string // the elements of this Ayah
	const at, aya = "translation_root/sura_list/sura", "translation_root/sura_list/sura/aya"
	for {
		t, err := d.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, refuse("not_xml", line(), "line %d is not XML: %v", line(), err)
		}
		here := strings.Join(path, "/")
		switch t := t.(type) {
		case xml.StartElement:
			path = append(path, t.Name.Local)
			content.Reset()
			number := ""
			for _, a := range t.Attr {
				if a.Name.Local == "number" && number == "" {
					number = a.Value
				} else if strings.HasPrefix(here, "translation_root/sura_list") {
					return nil, refuse("unknown_format", line(), "line %d has the attribute %s, which has no place there", line(), a.Name.Local)
				}
			}
			if t.Name.Space != "" {
				return nil, refuse("unknown_format", line(), "line %d has <%s> of another namespace", line(), t.Name.Local)
			}
			switch p := here + "/" + t.Name.Local; {
			case p == "/translation_root", p == "translation_root/meta", p == "translation_root/sura_list", here == "translation_root/meta":
			case p == at:
				if row.Key, _, err = address(number, "0", "0", line()); err != nil {
					return nil, err
				}
			case p == aya:
				k, _, err := address("0", number, number, line())
				if err != nil {
					return nil, err
				}
				if len(f.Rows) == maxRows {
					return nil, tooManyRows(line())
				}
				row = Row{Key: Key{row.Surah, k.Ayah}, To: k.Ayah, Line: line()}
				had = had[:0]
			case (p == aya+"/translation" || p == aya+"/footnotes") && !slices.Contains(had, t.Name.Local):
				had = append(had, t.Name.Local)
			default:
				return nil, refuse("unknown_format", line(), "line %d has <%s>, which has no place there", line(), t.Name.Local)
			}
		case xml.EndElement:
			switch s := content.String(); here {
			case aya + "/translation":
				row.Text = s
			case aya + "/footnotes":
				row.Notes = s
			case aya:
				f.Rows = append(f.Rows, row)
			default:
				f.quranEncMeta(here, s)
			}
			path = path[:len(path)-1]
			content.Reset()
		case xml.CharData:
			if here == aya || here == at || here == "translation_root/sura_list" || here == "translation_root" || here == "" {
				if strings.TrimSpace(string(t)) != "" {
					return nil, refuse("unknown_format", line(), "line %d has text outside of the texts", line())
				}
				continue
			}
			content.Write(t)
		case xml.Comment:
			if strings.HasPrefix(here, at) {
				return nil, refuse("unknown_format", line(), "line %d has a comment between the texts", line())
			}
		case xml.ProcInst: // only the declaration before everything else
			if here != "" || t.Target != "xml" {
				return nil, refuse("unknown_format", line(), "line %d has an instruction <?…?>, which we do not read", line())
			}
		case xml.Directive: // also inside a text
			return nil, refuse("unknown_format", line(), "line %d has a declaration <!…>, which we do not read", line())
		}
	}
	if len(f.Rows) == 0 {
		return nil, refuse("unknown_format", 1, "this XML has no translation in it as QuranEnc writes it")
	}
	return f, nil
}

func (f *File) quranEncMeta(path, value string) {
	name, is := strings.CutPrefix(path, "translation_root/meta/")
	if !is {
		return
	}
	switch name {
	case "id":
		f.About.ID = value
	case "title":
		f.About.Title = value
	case "language":
		f.About.Language = value
	case "url":
		f.About.URL = value
	case "updated_at":
		f.setUpdated(value)
	}
}
