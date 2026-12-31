package catalog

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// TextCheckArgs is the job of each day that looks at the texts, beside that of the Arabic.
type TextCheckArgs struct{}

// Kind names the job in the queue.
func (TextCheckArgs) Kind() string { return "text_check" }

type textCheckWorker struct {
	river.WorkerDefaults[TextCheckArgs]
	svc *Service
}

func (w *textCheckWorker) Work(ctx context.Context, _ *river.Job[TextCheckArgs]) error {
	return errors.Join(w.svc.RestartImports(ctx), w.svc.CheckTexts(ctx))
}

func (w *textCheckWorker) Timeout(*river.Job[TextCheckArgs]) time.Duration { return 30 * time.Minute }

// RestartImports queues the job of every text that waits for one, in case it got lost.
func (s *Service) RestartImports(ctx context.Context) error {
	ids, err := s.q.ListUnfinishedTexts(ctx)
	if err != nil {
		return fmt.Errorf("catalog: unfinished texts: %w", err)
	}
	for _, id := range ids {
		if err := db.InTx(ctx, s.pool, func(tx db.Tx) error {
			v, err := tx.GetTextVersion(ctx, id)
			if err != nil {
				return err
			}
			return s.goOn(ctx, tx, v)
		}); err != nil {
			return err
		}
	}
	return nil
}

// damaged is a text whose rows cannot even be read.
type damaged struct{ what string }

func (d *damaged) Error() string { return d.what }

// CheckTexts computes every text anew from its pieces. One that differs from what was
// imported is taken from everybody at once, and staff read why in the audit log.
func (s *Service) CheckTexts(ctx context.Context) error {
	ids, err := s.q.ListTextsToCheck(ctx)
	if err != nil {
		return fmt.Errorf("catalog: texts to check: %w", err)
	}
	var failed []error
	for _, id := range ids {
		if err := s.checkStored(ctx, id); err != nil {
			failed = append(failed, fmt.Errorf("text version %s: %w", id, err)) // the others are looked at all the same
		}
	}
	return errors.Join(failed...)
}

func (s *Service) checkStored(ctx context.Context, id uuid.UUID) error {
	v, err := s.q.GetTextVersion(ctx, id)
	if db.IsNoRows(err) {
		return nil // purged meanwhile
	}
	if err != nil {
		return err
	}
	wrong, err := wrongInText(ctx, s.q, v)
	if err != nil {
		return err
	}
	if len(wrong) == 0 {
		return s.q.MarkTextChecked(ctx, id)
	}
	s.log.ErrorContext(ctx, "a text is not as it was imported and is withdrawn", "text_version_id", id, "findings", summary(wrong), "count", len(wrong))
	return s.write(ctx, staff.System, func(tx db.Tx) (*staff.Change, error) {
		now, err := lockText(ctx, tx, id)
		if errors.Is(err, errTextNotFound) || errors.Is(err, errPurged) || err == nil && now.State != draft && now.State != published {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		return decideText(ctx, tx, staff.System, now, "text_version.check_fail", withdrawn, "it is not as it was imported: "+summary(wrong), draft, published)
	})
}

// wrongInText names everything about a stored text that is not as it was when it was made.
func wrongInText(ctx context.Context, q *sqlcdb.Queries, v sqlcdb.TextVersion) (wrong []string, err error) {
	if !texts.KnowsRules(int(v.Rules)) { // of a newer program: that says nothing about the text
		return nil, errUnknownRules
	}
	segments, err := segmentsOf(ctx, q, v.ID, nil)
	if broken := new(damaged); errors.As(err, &broken) {
		return []string{broken.what}, nil
	}
	if err != nil {
		return nil, err
	}
	for _, g := range segments {
		wrong = append(wrong, texts.Verify(g, int(v.Rules))...)
	}
	all, err := quran()
	if err != nil {
		return nil, err
	}
	if err := texts.Complete(segments, all); err != nil {
		wrong = append(wrong, err.Error())
	}
	if len(segments) != int(v.SegmentCount) || texts.Whole(segments) != v.SegmentsSha256 {
		wrong = append(wrong, "the fingerprint over all segments is another one")
	}
	return wrong, nil
}

// SurahIsSound computes the text of one Surah anew before a recording is bound to its
// fingerprints, together with the Bismillah of 1:1, which is read before most of them.
func SurahIsSound(ctx context.Context, q *sqlcdb.Queries, version uuid.UUID, surah int16) error {
	v, err := q.GetTextVersion(ctx, version)
	if v, err = staff.Held(v, err, errTextNotFound); err != nil {
		return err
	}
	if !texts.KnowsRules(int(v.Rules)) {
		return errUnknownRules
	}
	var wrong []string
	for _, n := range slices.Compact([]int16{1, surah}) {
		segments, err := segmentsOf(ctx, q, version, &n)
		if broken := new(damaged); errors.As(err, &broken) {
			wrong = append(wrong, broken.what)
		} else if err != nil {
			return err
		}
		for _, g := range segments {
			wrong = append(wrong, texts.Verify(g, int(v.Rules))...)
		}
	}
	if len(wrong) > 0 {
		return textDamaged(wrong)
	}
	return nil
}

func textDamaged(wrong []string) error {
	return &httperr.E{Status: http.StatusConflict, Code: "text_damaged", Message: "this text is not as it was imported: " + summary(wrong)}
}

// summary is for the log and the audit log.
func summary(found []string) string {
	const most = 10
	if len(found) > most {
		return strings.Join(found[:most], ", ") + fmt.Sprintf(" and %d more", len(found)-most)
	}
	return strings.Join(found, ", ")
}
