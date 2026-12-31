package catalog

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// What a person says about a Surah beside the publisher's own page (S81).
const (
	same    = "same"
	notSame = "not_same"
)

// SurahOfText is one Surah of a text, for whoever compares it with the publisher's own page
// or book, and what they said.
type SurahOfText struct {
	Surah           int16      `json:"surah"`
	AyahCount       int16      `json:"ayah_count"`
	SegmentCount    int        `json:"segment_count" doc:"Fewer than Ayahs where the translator joined some."`
	Letters         int        `json:"letters"`
	ExpectedLetters int        `json:"expected_letters" doc:"What the Arabic lets expect, as long as this text is as a whole."`
	StandsOut       bool       `json:"stands_out" doc:"Clearly shorter or longer than expected."`
	OddAyahs        []int16    `json:"odd_ayahs" doc:"Up to ten Ayahs that are clearly shorter or longer than expected: worth a look too."`
	Compare         []int16    `json:"compare" doc:"The Ayahs to compare: the first, the last, and one for each 50 Ayahs that the server drew by chance."`
	Verdict         *string    `json:"verdict" enum:"same,not_same" doc:"Null while nobody has compared it."`
	ComparedWith    string     `json:"compared_with"`
	ComparedBy      *uuid.UUID `json:"compared_by" format:"uuid"`
	ComparedByName  *string    `json:"compared_by_name"`
	ComparedAt      *time.Time `json:"compared_at"`
	SameAs          *uuid.UUID `json:"same_as" format:"uuid" doc:"The version in which somebody compared these very words. Null: it was this one."`
}

// SurahsOfText are all 114.
type SurahsOfText struct {
	Items []SurahOfText `json:"items"`
}

// Surahs lists the Surahs of a text whose segments are there.
func (s *Service) Surahs(ctx context.Context, version uuid.UUID) (SurahsOfText, error) {
	v, err := s.TextVersion(ctx, version)
	if err != nil {
		return SurahsOfText{}, err
	}
	if v.SegmentCount == 0 {
		return SurahsOfText{}, staff.StateConflict("a text", v.State)
	}
	segments, err := segmentsOf(ctx, s.q, version, nil)
	if err != nil {
		return SurahsOfText{}, err
	}
	q, err := quran()
	if err != nil {
		return SurahsOfText{}, err
	}
	rows, err := s.q.ListSurahComparisons(ctx, version)
	if err != nil {
		return SurahsOfText{}, err
	}
	out := SurahsOfText{Items: []SurahOfText{}}
	for _, l := range texts.Lengths(segments, q) {
		i := slices.IndexFunc(rows, func(r sqlcdb.ListSurahComparisonsRow) bool { return r.SurahComparison.SurahID == l.Surah })
		if i < 0 {
			return SurahsOfText{}, fmt.Errorf("catalog: Surah %d of the text %s has no row to compare it", l.Surah, version)
		}
		c := rows[i].SurahComparison
		out.Items = append(out.Items, SurahOfText{
			Surah: l.Surah, AyahCount: l.Ayahs, SegmentCount: l.Segments, Letters: l.Letters, ExpectedLetters: l.Expected, StandsOut: l.StandsOut, OddAyahs: l.Odd,
			Compare: c.Ayahs, Verdict: c.Verdict, ComparedWith: c.ComparedWith, ComparedBy: staff.IDOrNil(c.ComparedBy), ComparedByName: rows[i].ComparedByName,
			ComparedAt: staff.TimeOrNil(c.ComparedAt), SameAs: staff.IDOrNil(c.SameAs),
		})
	}
	return out, nil
}

// CompareSurahRequest is what somebody saw.
type CompareSurahRequest struct {
	Verdict      string `json:"verdict" enum:"same,not_same" doc:"not_same ends the version: a mended file of the publisher is a new one."`
	ComparedWith string `json:"compared_with" minLength:"1" maxLength:"500" doc:"The publisher's page or book, so that somebody else could look there again."`
}

// CompareSurah writes down that a person has compared a Surah with what the publisher has
// published. Without all 114 a text is not published.
func (s *Service) CompareSurah(ctx context.Context, who audit.Actor, version uuid.UUID, surah int16, req CompareSurahRequest) (TextVersionView, error) {
	with := strings.TrimSpace(req.ComparedWith)
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		v, err := lockText(ctx, tx, version)
		if err != nil {
			return nil, err
		}
		if v.State != draft && v.State != withdrawn {
			return nil, staff.StateConflict("a text", v.State)
		}
		row, err := tx.JudgeSurah(ctx, sqlcdb.JudgeSurahParams{
			TextVersionID: version, SurahID: surah, Verdict: req.Verdict, ComparedWith: with, ComparedBy: staff.ActorID(who),
		})
		if err != nil {
			return nil, err
		}
		changes := map[string]any{"surah": surah, "verdict": req.Verdict, "ayahs": row.Ayahs}
		if req.Verdict == notSame {
			if _, err := tx.DecideTextVersion(ctx, sqlcdb.DecideTextVersionParams{
				ID: version, State: refused, Reason: fmt.Sprintf("Surah %d is not the same as in: %s", surah, with), DecidedBy: staff.ActorID(who),
			}); err != nil {
				return nil, err
			}
			changes["state"] = moved(v.State, refused)
		}
		return textChange("text_version.compare_surah", version, changes), nil
	})
	if err != nil {
		return TextVersionView{}, err
	}
	return s.TextVersion(ctx, version)
}

// toCompare writes down which Surahs somebody has to compare, and at which Ayahs. Those whose
// words somebody has compared in another version are done.
func toCompare(ctx context.Context, tx db.Tx, v sqlcdb.TextVersion, q *texts.Quran) (open int, err error) {
	before, err := tx.ListSurahsComparedBefore(ctx, sqlcdb.ListSurahsComparedBeforeParams{EditionID: v.EditionID, ID: v.ID})
	if err != nil {
		return 0, fmt.Errorf("catalog: Surahs that were compared: %w", err)
	}
	rows := make([]sqlcdb.CreateSurahComparisonsParams, 114)
	for i := range rows {
		surah := int16(i + 1)
		drawn, err := draw(q.Length(surah))
		if err != nil {
			return 0, err
		}
		rows[i] = sqlcdb.CreateSurahComparisonsParams{TextVersionID: v.ID, SurahID: surah, Ayahs: drawn}
		n := slices.IndexFunc(before, func(b sqlcdb.ListSurahsComparedBeforeRow) bool { return b.SurahID == surah })
		if n < 0 {
			open++
			continue
		}
		b, verdict := before[n], same
		rows[i].Verdict, rows[i].ComparedWith, rows[i].ComparedBy, rows[i].ComparedAt, rows[i].SameAs = &verdict, b.ComparedWith, b.ComparedBy, b.ComparedAt, staff.Given(b.TextVersionID)
	}
	if _, err := tx.CreateSurahComparisons(ctx, rows); err != nil {
		return 0, fmt.Errorf("catalog: write down what to compare: %w", err)
	}
	return open, nil
}

// draw takes the first Ayah, the last, and one by chance for each 50 Ayahs of the Surah,
// which nobody can know before the text is there.
func draw(length int16) ([]int16, error) {
	if length < 3 {
		return nil, errors.New("catalog: no Surah is as short as this")
	}
	ayahs := []int16{1, length}
	for want := min(int(length), 2+(int(length)+49)/50); len(ayahs) < want; {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(length)-2))
		if err != nil {
			return nil, err
		}
		if a := int16(n.Int64()) + 2; !slices.Contains(ayahs, a) {
			ayahs = append(ayahs, a)
		}
	}
	slices.Sort(ayahs)
	return ayahs, nil
}
