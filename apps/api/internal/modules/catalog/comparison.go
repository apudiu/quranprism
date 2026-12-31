package catalog

import (
	"context"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// ChangeCount says how many passages of one Surah differ, and in what.
type ChangeCount struct {
	Surah  int16 `json:"surah"`
	Spoken int   `json:"spoken" doc:"Other words to read: these need a new recording."`
	Text   int   `json:"text" doc:"The text, but nothing that is read: a bracket, a blank."`
	Notes  int   `json:"notes" doc:"Only notes or their numbers."`
}

// TextComparison counts what differs between two versions of an Edition (ADM-18).
type TextComparison struct {
	Before TextVersionView `json:"before"`
	After  TextVersionView `json:"after"`
	Total  ChangeCount     `json:"total" doc:"For all Surahs; its surah is 0."`
	Surahs []ChangeCount   `json:"surahs" doc:"Those in which something differs."`
	// The counts do not say it: a passage of which text and note differ is counted as text.
	SameWordsAndNotes bool `json:"same_words_and_notes" doc:"Nothing differs that is read, and no note. Where a permission allows only the newest text, an older one still counts as that one."`
}

// TextChange is one passage of which two versions have not the same.
type TextChange struct {
	Surah               int16             `json:"surah"`
	AyahFrom            int16             `json:"ayah_from"`
	AyahTo              int16             `json:"ayah_to"`
	Change              string            `json:"change" enum:"spoken,text,notes"`
	PassagesDiffer      bool              `json:"passages_differ" doc:"One version joins Ayahs that the other does not."`
	WithAddedDiffers    bool              `json:"with_added_differs" doc:"A narrator who reads the added words reads something else."`
	WithoutAddedDiffers bool              `json:"without_added_differs" doc:"So does one who leaves them out."`
	Before              []SegmentView     `json:"before"`
	After               []SegmentView     `json:"after"`
	Words               []texts.TextPiece `json:"words" doc:"Both texts laid over each other: same and removed in a row are the old one, same and added the new one. Several segments are divided by a line end."`
	Notes               []texts.TextPiece `json:"notes" doc:"The same for the notes as received."`
}

// ChangeFilter narrows the list.
type ChangeFilter struct {
	Surah  int16  `query:"surah" minimum:"0" maximum:"114" doc:"0 for all."`
	Change string `query:"change" enum:"spoken,text,notes"`
}

// changesBetween is what C5c asks for the recordings that a new version touches: those of the
// kind texts.ChangeSpoken, by the narrator's way of reading.
func (s *Service) changesBetween(ctx context.Context, before, after uuid.UUID) (from, to TextVersionView, changes []texts.Change, err error) {
	if from, err = s.TextVersion(ctx, before); err != nil {
		return from, to, nil, err
	}
	if to, err = s.TextVersion(ctx, after); err != nil {
		return from, to, nil, err
	}
	if from.EditionID != to.EditionID {
		return from, to, nil, httperr.Invalid("before", "this is a text of another Edition")
	}
	for _, v := range []TextVersionView{from, to} {
		if v.SegmentCount == 0 {
			return from, to, nil, staff.StateConflict("a text", v.State)
		}
	}
	old, err := segmentsOf(ctx, s.q, before, nil)
	if err != nil {
		return from, to, nil, err
	}
	now, err := segmentsOf(ctx, s.q, after, nil)
	if err != nil {
		return from, to, nil, err
	}
	return from, to, texts.Compare(old, now), nil
}

// CompareTexts counts what differs, for each Surah.
func (s *Service) CompareTexts(ctx context.Context, after, before uuid.UUID) (TextComparison, error) {
	from, to, changes, err := s.changesBetween(ctx, before, after)
	if err != nil {
		return TextComparison{}, err
	}
	out := TextComparison{Before: from, After: to, Surahs: []ChangeCount{}, SameWordsAndNotes: true}
	for _, c := range changes {
		// As text_is_latest has it (S98).
		if c.Kind == texts.ChangeSpoken || c.RangesDiffer || c.Before[0].NotesRaw != c.After[0].NotesRaw {
			out.SameWordsAndNotes = false
		}
		if n := len(out.Surahs); n == 0 || out.Surahs[n-1].Surah != c.Surah {
			out.Surahs = append(out.Surahs, ChangeCount{Surah: c.Surah})
		}
		for _, count := range []*ChangeCount{&out.Total, &out.Surahs[len(out.Surahs)-1]} {
			switch c.Kind {
			case texts.ChangeSpoken:
				count.Spoken++
			case texts.ChangeText:
				count.Text++
			case texts.ChangeNotes:
				count.Notes++
			}
		}
	}
	return out, nil
}

// TextChanges are the passages that differ, in the order of the text.
func (s *Service) TextChanges(ctx context.Context, after, before uuid.UUID, page pagination.Query, f ChangeFilter) ([]TextChange, int64, error) {
	_, _, changes, err := s.changesBetween(ctx, before, after)
	if err != nil {
		return nil, 0, err
	}
	var out []TextChange
	total := 0
	for _, c := range changes {
		if f.Surah != 0 && c.Surah != f.Surah || f.Change != "" && c.Kind != f.Change {
			continue
		}
		if total++; total <= page.Offset || len(out) == page.Limit {
			continue
		}
		t := TextChange{
			Surah: c.Surah, AyahFrom: c.From, AyahTo: c.To, Change: c.Kind,
			PassagesDiffer: c.RangesDiffer, WithAddedDiffers: c.WithAdded, WithoutAddedDiffers: c.WithoutAdded,
		}
		var raw, notes [2]string
		for i, side := range [][]texts.Segment{c.Before, c.After} {
			for n, g := range side {
				if n > 0 {
					raw[i] += "\n"
					notes[i] += "\n"
				}
				raw[i] += g.Raw
				notes[i] += g.NotesRaw
				if i == 0 {
					t.Before = append(t.Before, segmentView(g))
				} else {
					t.After = append(t.After, segmentView(g))
				}
			}
		}
		t.Words, t.Notes = texts.Differences(raw[0], raw[1]), texts.Differences(notes[0], notes[1])
		out = append(out, t)
	}
	return out, int64(total), nil
}
