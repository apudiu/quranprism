package recitation

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// What is offered can end without anybody doing anything: a permission runs out over night.
// So nobody is asked to say that something ended. A job compares what is offered with what was
// offered when it looked last, writes down what is gone, and tells everybody who wants to know.

// OfferEnding is something that stopped being offered.
type OfferEnding struct {
	ID        int64 // later ones have higher numbers
	ReciterID uuid.UUID
	Surah     *int16   // nil: all that this Reciter still offers
	Countries []string // only there; empty: everywhere
	Reasons   []string // "permission.audio_hosting", as in SurahOffer
	NoticedAt time.Time
}

// OfferListener wants to know what stopped being offered. Put one into the fx group
// "offer_listeners" with ListensToOffers.
type OfferListener interface {
	// OfferListener is its name, which lasts: by it is remembered how far it got.
	OfferListener() string
	// OffersEnded gets each ending once, in order. What it writes with tx and that it was told
	// are committed together; with an error it is told again. By then, the same may be offered
	// again: ask offered_recitation where that matters.
	OffersEnded(ctx context.Context, tx db.Tx, ended []OfferEnding) error
}

// OffersArgs is the job that looks what is not offered any more.
type OffersArgs struct {
	// Slot is set after a change by staff, and 0 for the job of every few minutes.
	Slot int64 `json:"slot,omitempty"`
}

// Kind names the job in the queue.
func (OffersArgs) Kind() string { return "offers_look" }

// InsertOpts satisfies river.JobArgsWithInsertOpts. The next one comes in a few minutes.
func (OffersArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 3} }

type offersWorker struct {
	river.WorkerDefaults[OffersArgs]
	svc       *Service
	listeners []OfferListener
}

func (w *offersWorker) Work(ctx context.Context, _ *river.Job[OffersArgs]) error {
	return w.svc.LookAtOffers(ctx, w.listeners...)
}

// lookout is told about every change that staff make, and has the job look soon after.
type lookout struct{ jobs *queue.Client }

func newLookout(jobs *queue.Client) catalog.Withdrawals { return lookout{jobs} }

const slot = 5 * time.Second

// Check queues one job for all changes of the same few seconds, which begins when they are
// over. One that is told while it already runs would miss the last of them.
func (l lookout) Check(ctx context.Context, tx db.Tx) error {
	n := time.Now().UnixNano()/int64(slot) + 1
	_, err := l.jobs.InsertTx(ctx, tx.Pgx, OffersArgs{Slot: n}, &river.InsertOpts{
		ScheduledAt: time.Unix(0, n*int64(slot)), UniqueOpts: river.UniqueOpts{ByArgs: true},
	})
	if err != nil {
		return fmt.Errorf("recitation: look at offers soon: %w", err)
	}
	return nil
}

// LookAtOffers writes down what stopped being offered since it looked last, and tells the listeners.
func (s *Service) LookAtOffers(ctx context.Context, listeners ...OfferListener) error {
	for _, l := range listeners {
		if err := s.q.AddOfferListener(ctx, l.OfferListener()); err != nil {
			return fmt.Errorf("recitation: listener: %w", err)
		}
	}
	if err := db.InTx(ctx, s.pool, func(tx db.Tx) error {
		if err := tx.LockOffers(ctx); err != nil {
			return err
		}
		surahs, err := tx.EndOffers(ctx)
		if err != nil {
			return err
		}
		reciters, err := tx.EndOffersInCountries(ctx)
		if surahs+reciters > 0 {
			s.log.InfoContext(ctx, "something is not offered any more", "surahs", surahs, "reciters_in_countries", reciters)
		}
		return err
	}); err != nil {
		return fmt.Errorf("recitation: look at offers: %w", err)
	}
	var failed []error
	for _, l := range listeners { // one that fails holds up nobody else
		for more := true; more; {
			var err error
			if more, err = s.tell(ctx, l); err != nil {
				failed = append(failed, fmt.Errorf("recitation: tell %s: %w", l.OfferListener(), err))
			}
		}
	}
	return errors.Join(failed...)
}

const toldAtOnce = 500

func (s *Service) tell(ctx context.Context, l OfferListener) (more bool, err error) {
	err = db.InTx(ctx, s.pool, func(tx db.Tx) error {
		after, err := tx.LockOfferListener(ctx, l.OfferListener())
		if err != nil {
			return err
		}
		rows, err := tx.ListOfferEndings(ctx, sqlcdb.ListOfferEndingsParams{After: after, PageLimit: toldAtOnce})
		if err != nil || len(rows) == 0 {
			return err
		}
		ended := make([]OfferEnding, len(rows))
		for i, r := range rows {
			ended[i] = OfferEnding{ID: r.ID, ReciterID: r.ReciterID, Surah: r.SurahID, Countries: r.Countries, Reasons: inOrder(r.Reasons), NoticedAt: r.NoticedAt}
		}
		if err := l.OffersEnded(ctx, tx, ended); err != nil {
			return err
		}
		more = len(rows) == toldAtOnce
		return tx.SetOfferListener(ctx, sqlcdb.SetOfferListenerParams{Name: l.OfferListener(), ToldTo: rows[len(rows)-1].ID})
	})
	return more && err == nil, err
}

// OffersCheckArgs is the job of each day that looks whether what is published still holds.
type OffersCheckArgs struct{}

// Kind names the job in the queue.
func (OffersCheckArgs) Kind() string { return "offers_check" }

type offersCheckWorker struct {
	river.WorkerDefaults[OffersCheckArgs]
	svc *Service
}

func (w *offersCheckWorker) Work(ctx context.Context, _ *river.Job[OffersCheckArgs]) error {
	_, err := w.svc.CheckOffers(ctx)
	return err
}

func (w *offersCheckWorker) Timeout(*river.Job[OffersCheckArgs]) time.Duration {
	return 30 * time.Minute
}

// CheckOffers looks at every published Surah anew: whether all of its files are there, they
// are those that were checked, and its text is published. What does not hold is withdrawn, and staff
// read why in the audit log. That never happens while the program does what it should.
func (s *Service) CheckOffers(ctx context.Context) (fallen int, err error) {
	reciters, err := s.q.ListRecitersThatFell(ctx)
	if err != nil {
		return 0, fmt.Errorf("recitation: check offers: %w", err)
	}
	var failed []error
	for _, id := range reciters {
		err := s.write(ctx, staff.System, func(tx db.Tx) (*staff.Change, error) {
			if _, err := lockReciter(ctx, tx, id, catalog.OpenSources); err != nil {
				return nil, err
			}
			fell, err := withdrawFallen(ctx, tx, id, nil, "the check of the night found that its files, its audio check or its text are not there any more")
			if err != nil || len(fell) == 0 {
				return nil, err
			}
			fallen += len(fell)
			s.log.ErrorContext(ctx, "published Surahs do not hold and are withdrawn", "reciter_id", id, "surahs", fell)
			return &staff.Change{Action: "reciter.check_fail", Subject: "reciter", ID: id, Changes: map[string]any{"surahs_withdrawn": fell}}, nil
		})
		if err != nil && !catalog.IsPurged(err) {
			failed = append(failed, fmt.Errorf("reciter %s: %w", id, err)) // the others are looked at all the same
		}
	}
	return fallen, errors.Join(failed...)
}

// endingWithin is how long before an end staff hear of it (ADM-16).
const endingWithin = 60

// EndingOffer is something that will stop being offered if nobody does anything.
type EndingOffer struct {
	ReciterID uuid.UUID  `json:"reciter_id" format:"uuid"`
	Slug      string     `json:"slug"`
	Name      *string    `json:"name" doc:"Null: not named by the publisher."`
	LastDay   string     `json:"last_day" format:"date" doc:"The last day on which it is offered, in UTC."`
	DaysLeft  int32      `json:"days_left" doc:"0: today is the last one."`
	Surahs    []int16    `json:"surahs" doc:"What ends then."`
	Countries []string   `json:"countries" doc:"Where else it ends for the Surahs that stay."`
	Missing   []Obstacle `json:"missing" doc:"What will be missing then."`
}

// EndingOffers are all of them, the next one first.
type EndingOffers struct {
	Items []EndingOffer `json:"items"`
}

// EndingOffers asks the rule for each day on which some permission ends.
func (s *Service) EndingOffers(ctx context.Context) (EndingOffers, error) {
	rows, err := s.q.ListOffersEndingSoon(ctx, endingWithin)
	if err != nil {
		return EndingOffers{}, fmt.Errorf("recitation: ending offers: %w", err)
	}
	out := EndingOffers{Items: make([]EndingOffer, len(rows))}
	for i, r := range rows {
		item := EndingOffer{
			ReciterID: r.ReciterID, Slug: r.Slug, Name: r.Name, LastDay: r.LastDay.Time.Format(time.DateOnly), DaysLeft: r.DaysLeft,
			Surahs: r.Surahs, Countries: r.Countries, Missing: []Obstacle{},
		}
		for _, what := range inOrder(r.Missing) {
			_, o := obstacleOf(what)
			item.Missing = append(item.Missing, Obstacle{What: o.what, Says: o.says})
		}
		out.Items[i] = item
	}
	return out, nil
}
