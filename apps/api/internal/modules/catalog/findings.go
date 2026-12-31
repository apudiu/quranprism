package catalog

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// TextFindingView is one question about a text, and its answer (ADM-17).
type TextFindingView struct {
	ID             uuid.UUID            `json:"id" format:"uuid"`
	TextVersionID  uuid.UUID            `json:"text_version_id" format:"uuid"`
	Kind           string               `json:"kind" enum:"identity,version,language,round_brackets,joined,reading,markup,characters,copy,shifted,script,length"`
	Pattern        string               `json:"pattern" doc:"The same for findings that are alike."`
	Surah          *int16               `json:"surah" doc:"Null when it is about the whole file."`
	AyahFrom       *int16               `json:"ayah_from"`
	AyahTo         *int16               `json:"ayah_to"`
	Details        texts.FindingDetails `json:"details"`
	Answer         *texts.FindingAnswer `json:"answer" doc:"Null while it is open."`
	Reason         string               `json:"reason"`
	AnsweredBy     *uuid.UUID           `json:"answered_by" format:"uuid"`
	AnsweredByName *string              `json:"answered_by_name"`
	AnsweredAt     *time.Time           `json:"answered_at"`
}

func textFindingView(r sqlcdb.ListImportChecksRow) TextFindingView {
	c := r.ImportCheck
	out := TextFindingView{
		ID: c.ID, TextVersionID: c.TextVersionID, Kind: c.Kind, Pattern: c.Pattern, Surah: c.SurahID, AyahFrom: c.AyahFrom, AyahTo: c.AyahTo,
		Reason: c.Reason, AnsweredBy: staff.IDOrNil(c.AnsweredBy), AnsweredByName: r.AnsweredByName, AnsweredAt: staff.TimeOrNil(c.AnsweredAt),
	}
	_ = json.Unmarshal(c.Details, &out.Details) // ours alone; who answers reads it again and says when it is broken
	if c.Answer != nil {
		_ = json.Unmarshal(c.Answer, &out.Answer)
	}
	return out
}

// TextFindingFilter narrows the list.
type TextFindingFilter struct {
	Kind    string `query:"kind" maxLength:"40"`
	Pattern string `query:"pattern" maxLength:"400"`
	Surah   int16  `query:"surah" minimum:"0" maximum:"114" doc:"0 for all."`
	Open    string `query:"open" enum:"true,false"`
}

// TextFindings lists those of one version, in the order of the text.
func (s *Service) TextFindings(ctx context.Context, version uuid.UUID, page pagination.Query, f TextFindingFilter) ([]TextFindingView, int64, error) {
	if _, err := s.TextVersion(ctx, version); err != nil {
		return nil, 0, err
	}
	p := sqlcdb.ListImportChecksParams{
		TextVersionID: version, Kind: staff.TextOrNil(f.Kind), Pattern: staff.TextOrNil(f.Pattern), IsOpen: staff.YesOrNo(f.Open),
		PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	}
	if f.Surah != 0 {
		p.SurahID = &f.Surah
	}
	rows, err := s.q.ListImportChecks(ctx, p)
	items, total := staff.Viewed(rows, textFindingView, func(r sqlcdb.ListImportChecksRow) int64 { return r.Total })
	return items, total, err
}

// TextFindingCount says how many findings are alike.
type TextFindingCount struct {
	Kind    string `json:"kind"`
	Pattern string `json:"pattern"`
	Count   int64  `json:"count"`
	Open    int64  `json:"open"`
}

// TextFindingCounts are those of one version.
type TextFindingCounts struct {
	Items []TextFindingCount `json:"items"`
}

// CountTextFindings is the overview of the import check.
func (s *Service) CountTextFindings(ctx context.Context, version uuid.UUID) (TextFindingCounts, error) {
	if _, err := s.TextVersion(ctx, version); err != nil {
		return TextFindingCounts{}, err
	}
	rows, err := s.q.CountImportChecks(ctx, version)
	if err != nil {
		return TextFindingCounts{}, err
	}
	out := make([]TextFindingCount, len(rows))
	for i, r := range rows {
		out[i] = TextFindingCount(r)
	}
	return TextFindingCounts{Items: out}, nil
}

// AnswerTextFindingRequest answers one finding. It can be answered anew until the segments
// are made.
type AnswerTextFindingRequest struct {
	texts.FindingAnswer
	Reason string `json:"reason" minLength:"1" maxLength:"2000"`
}

func findingOf(c sqlcdb.ImportCheck) (texts.Finding, error) {
	f := texts.Finding{Kind: c.Kind, Pattern: c.Pattern}
	if c.SurahID != nil {
		f.Surah, f.From, f.To = *c.SurahID, *c.AyahFrom, *c.AyahTo
	}
	if err := json.Unmarshal(c.Details, &f.Details); err != nil {
		return f, fmt.Errorf("catalog: details of the finding %s: %w", c.ID, err)
	}
	return f, nil
}

func answersOf(ctx context.Context, q *sqlcdb.Queries, version uuid.UUID) ([]texts.Answered, error) {
	rows, err := q.ListAllImportChecks(ctx, version)
	if err != nil {
		return nil, err
	}
	out := make([]texts.Answered, len(rows))
	for i, r := range rows {
		if out[i].Finding, err = findingOf(r); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(r.Answer, &out[i].Answer); err != nil {
			return nil, fmt.Errorf("catalog: answer to the finding %s: %w", r.ID, err)
		}
	}
	return out, nil
}

// fits checks an answer and makes it what is stored.
func fits(c sqlcdb.ImportCheck, a texts.FindingAnswer) (string, error) {
	f, err := findingOf(c)
	if err != nil {
		return "", err
	}
	if err := texts.Check(f, a); err != nil {
		no := new(texts.ErrAnswer)
		if errors.As(err, &no) {
			return "", httperr.InvalidAs("answer_does_not_fit", "answer", no.Says)
		}
		if errors.Is(err, texts.ErrOtherRules) {
			return "", httperr.New(409, "read_differently", "this program reads the file in another way than when this was asked: refuse the text and import it again")
		}
		return "", err
	}
	raw, err := json.Marshal(a)
	return string(raw), err
}

// lockForAnswers locks a version whose questions are open.
func lockForAnswers(ctx context.Context, tx db.Tx, version uuid.UUID) (sqlcdb.TextVersion, error) {
	v, err := lockText(ctx, tx, version)
	if err != nil {
		return v, err
	}
	if v.State != checking {
		return v, staff.StateConflict("a text", v.State)
	}
	return v, nil
}

// AnswerTextFinding says what a person has decided.
func (s *Service) AnswerTextFinding(ctx context.Context, who audit.Actor, id uuid.UUID, req AnswerTextFindingRequest) (TextFindingView, error) {
	c, err := s.q.GetImportCheck(ctx, id)
	if c, err = staff.Held(c, err, errFindingNotFound); err != nil {
		return TextFindingView{}, err
	}
	err = s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		if _, err := lockForAnswers(ctx, tx, c.TextVersionID); err != nil {
			return nil, err
		}
		if c, err = tx.GetImportCheck(ctx, id); err != nil { // as it is under the lock
			return nil, err
		}
		answer, err := fits(c, req.FindingAnswer)
		if err != nil {
			return nil, err
		}
		if _, err := tx.AnswerImportChecks(ctx, sqlcdb.AnswerImportChecksParams{
			Ids: []uuid.UUID{id}, Answers: []string{answer}, TextVersionID: c.TextVersionID, Reason: strings.TrimSpace(req.Reason), AnsweredBy: staff.ActorID(who),
		}); err != nil {
			return nil, err
		}
		return &staff.Change{Action: "text_finding.answer", Subject: "text_finding", ID: id, Changes: map[string]any{
			"text_version_id": c.TextVersionID, "kind": c.Kind, "surah": c.SurahID, "ayah_from": c.AyahFrom,
			// The pieces hold words of the text, and the reason may: both stand with the finding.
			"answer": req.Answer, "choices": req.Choices, "answer_sha256": moved(fingerprint(c.Answer), fingerprint([]byte(answer))),
		}}, nil
	})
	if err != nil {
		return TextFindingView{}, err
	}
	rows, err := s.q.ListImportChecks(ctx, sqlcdb.ListImportChecksParams{TextVersionID: c.TextVersionID, ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errFindingNotFound)
	if err != nil {
		return TextFindingView{}, err
	}
	return textFindingView(row), nil
}

func fingerprint(raw []byte) string {
	if raw == nil {
		return ""
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// alike are the kinds where one answer may cover all findings of a pattern. The others ask
// about something that is another thing each time.
var alike = []string{texts.FindReading, texts.FindMarkup, texts.FindCharacters}

// AnswerAlikeRequest answers all open findings of one pattern.
type AnswerAlikeRequest struct {
	Kind    string `json:"kind" enum:"reading,markup,characters"`
	Pattern string `json:"pattern" minLength:"1" maxLength:"400"`
	Choice  string `json:"choice,omitempty" enum:"text,added,note,label,as_it_is" doc:"reading: what every unclear sign is that leaves a choice. The other kinds are accepted as they are."`
	Count   int    `json:"count" minimum:"1" doc:"How many open findings of this pattern you were shown. If there are others by now, nothing happens."`
	Reason  string `json:"reason" minLength:"1" maxLength:"2000"`
}

// AnswerAlikeTextFindings is for a publisher who writes something in one way throughout. It
// stays the answer of a person, who has seen how many there are.
func (s *Service) AnswerAlikeTextFindings(ctx context.Context, who audit.Actor, version uuid.UUID, req AnswerAlikeRequest) (TextVersionView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		if _, err := lockForAnswers(ctx, tx, version); err != nil {
			return nil, err
		}
		rows, err := tx.ListAllImportChecks(ctx, version)
		if err != nil {
			return nil, err
		}
		p := sqlcdb.AnswerImportChecksParams{TextVersionID: version, Reason: strings.TrimSpace(req.Reason), AnsweredBy: staff.ActorID(who)}
		for _, c := range rows {
			if c.Kind != req.Kind || c.Pattern != req.Pattern || c.Answer != nil || !slices.Contains(alike, c.Kind) {
				continue
			}
			f, err := findingOf(c)
			if err != nil {
				return nil, err
			}
			a := texts.FindingAnswer{Answer: f.Details.Answers[0]}
			if f.Details.Alone {
				return nil, errAnswerAlone
			}
			for _, p := range f.Details.Places {
				choice := req.Choice
				if len(p.Choices) == 1 { // there is nothing to choose, and whoever names the pattern has seen it
					choice = p.Choices[0]
				}
				a.Choices = append(a.Choices, choice)
			}
			answer, err := fits(c, a)
			if err != nil {
				return nil, err
			}
			p.Ids, p.Answers = append(p.Ids, c.ID), append(p.Answers, answer)
		}
		if len(p.Ids) != req.Count {
			return nil, errFindingsOther
		}
		if _, err := tx.AnswerImportChecks(ctx, p); err != nil {
			return nil, err
		}
		return textChange("text_version.answer", version, map[string]any{
			"kind": req.Kind, "choice": req.Choice, "count": req.Count,
		}), nil
	})
	if err != nil {
		return TextVersionView{}, err
	}
	return s.TextVersion(ctx, version)
}

// CompleteTextCheck ends the questions: the segments are made from the answers, and after
// that no answer changes any more.
func (s *Service) CompleteTextCheck(ctx context.Context, who audit.Actor, version uuid.UUID) (TextVersionView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		if _, err := lockForAnswers(ctx, tx, version); err != nil {
			return nil, err
		}
		row, err := tx.SetTextBuilding(ctx, version) // refused by the database while something is open
		if err != nil {
			return nil, err
		}
		return textChange("text_version.complete", version, map[string]any{"state": moved(checking, building)}), s.goOn(ctx, tx, row)
	})
	if err != nil {
		return TextVersionView{}, err
	}
	return s.TextVersion(ctx, version)
}
