package content

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"go.uber.org/fx"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

const (
	lockWait     = "3s"             // for the row of the source; whoever holds it longer is stuck
	firstCheck   = 6 * time.Second  // how long the start of the API waits for its check
	writeRefusal = 4 * time.Second  // and for writing down that it failed
	lookAgain    = 10 * time.Second // when this process could not check
	lookAtAge    = time.Hour
)

// What the audit log calls it.
const (
	actionFail    = "content.check_fail"
	actionPass    = "content.check_pass"
	actionOverdue = "content.check_overdue"
)

// Check compares all tables of this module with the files, and writes down the result, which
// every process reads before it serves any of it. A check that cannot run counts as one that
// failed: the text is closed, and the error comes back so that somebody tries again.
func (s *Service) Check(ctx context.Context) error {
	err := s.check(ctx)
	if err == nil {
		s.checked.Store(true)
		return nil
	}
	if errors.Is(ctx.Err(), context.Canceled) {
		return err // this process ends, which says nothing about the text
	}
	s.log.ErrorContext(ctx, "the Arabic text could not be checked and is not served", "err", err)
	s.refuse(ctx, []string{"the check could not run"})
	s.checked.Store(false)
	return err
}

func (s *Service) check(ctx context.Context) error {
	p, err := load()
	if err != nil {
		return err
	}
	return s.withSource(ctx, func(q *sqlcdb.Queries, source sqlcdb.ArabicSource) error {
		st, err := readStored(ctx, q)
		if err != nil {
			return err
		}
		if found := p.check(source, st); len(found) > 0 {
			s.log.ErrorContext(ctx, "the Arabic text is not the pinned one and is not served", "findings", summary(found), "count", len(found))
			return s.writeRefusal(ctx, q, source, found)
		}
		if err := q.PassArabic(ctx); err != nil {
			return fmt.Errorf("content: write down the check: %w", err)
		}
		if source.RefusedSince.Valid {
			return s.record(ctx, q, actionPass, nil)
		}
		return nil
	})
}

// withSource runs fn while it holds the row of the source, so that two checks do not both
// report the same, and no ingest writes in between. Without a source there is no text, and
// nothing to do: it is not served either.
func (s *Service) withSource(ctx context.Context, fn func(*sqlcdb.Queries, sqlcdb.ArabicSource) error) error {
	return db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		if err := q.LimitLockWait(ctx, lockWait); err != nil {
			return fmt.Errorf("content: limit the wait: %w", err)
		}
		source, err := q.LockArabicSource(ctx)
		if db.IsNoRows(err) {
			s.log.ErrorContext(ctx, "the Arabic text is not in the database and is not served: run `qp content:ingest`")
			return nil
		}
		if err != nil {
			return fmt.Errorf("content: source: %w", err)
		}
		return fn(q, source)
	})
}

// refuse closes the text for every process, or at least for this one when that cannot be
// written down. The caller may have gone away; this happens all the same.
func (s *Service) refuse(ctx context.Context, found []string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), writeRefusal)
	defer cancel()
	err := s.withSource(ctx, func(q *sqlcdb.Queries, source sqlcdb.ArabicSource) error {
		return s.writeRefusal(ctx, q, source, found)
	})
	if err != nil {
		s.checked.Store(false)
		s.log.ErrorContext(ctx, "that the Arabic text is closed could not be written down; it is closed in this process", "err", err)
	}
}

// writeRefusal keeps what was found last. Only the first of a row is news for the audit log.
func (s *Service) writeRefusal(ctx context.Context, q *sqlcdb.Queries, source sqlcdb.ArabicSource, found []string) error {
	if err := q.RefuseArabic(ctx, found); err != nil {
		return fmt.Errorf("content: write down the findings: %w", err)
	}
	if source.RefusedSince.Valid {
		return nil
	}
	return s.record(ctx, q, actionFail, map[string]any{"findings": summary(found), "count": len(found)})
}

func (s *Service) record(ctx context.Context, q *sqlcdb.Queries, action string, changes map[string]any) error {
	return s.audit.RecordTx(ctx, q, audit.Params{
		Actor: audit.Actor{Kind: audit.KindSystem}, Action: action, SubjectType: "arabic_source", Changes: changes,
	})
}

// ReportOverdue tells the log each time, and staff once, when no check has passed for 36
// hours. The daily job does not come to it by itself when no worker runs, so the API looks.
func (s *Service) ReportOverdue(ctx context.Context) error {
	age, err := s.q.GetArabicCheckAge(ctx)
	if db.IsNoRows(err) || err == nil && !age.Overdue {
		return nil
	}
	if err != nil {
		return fmt.Errorf("content: age of the check: %w", err)
	}
	s.log.ErrorContext(ctx, "no check of the Arabic text has passed for more than 36 hours: do serve:worker and serve:cron run?", "last", age.Last)
	return s.withSource(ctx, func(q *sqlcdb.Queries, _ sqlcdb.ArabicSource) error {
		n, err := q.MarkArabicOverdue(ctx)
		if err != nil || n == 0 {
			return err
		}
		return s.record(ctx, q, actionOverdue, map[string]any{"last_check": age.Last})
	})
}

// KeepWatch is for the API. It checks before the listener opens, but the API starts whatever
// comes of it: signing in has nothing to do with the text. While this process has not been
// able to check, it tries again.
func KeepWatch(lc fx.Lifecycle, s *Service) {
	ctx, stop := context.WithCancel(context.Background())
	ended := make(chan struct{})
	lc.Append(fx.Hook{
		OnStart: func(start context.Context) error {
			first, cancel := context.WithTimeout(start, firstCheck)
			defer cancel()
			_ = s.Check(first) // logged, and tried again below
			go func() {
				defer close(ended)
				s.watch(ctx)
			}()
			return nil
		},
		OnStop: func(context.Context) error {
			stop()
			<-ended
			return nil
		},
	})
}

func (s *Service) watch(ctx context.Context) {
	tick := time.NewTicker(lookAgain)
	defer tick.Stop()
	var aged time.Time
	for {
		if !s.checked.Load() {
			_ = within(ctx, s.Check) // logged
		}
		if time.Since(aged) >= lookAtAge && within(ctx, s.ReportOverdue) == nil {
			aged = time.Now()
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func within(ctx context.Context, fn func(context.Context) error) error {
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	return fn(ctx)
}

// difference is what the tables lack, and what is there and should not be.
type difference struct {
	surahs []sqlcdb.CreateSurahsParams
	ayahs  []sqlcdb.CreateAyahsParams
	wrong  []string
}

// compare looks at what is Tanzil's: Surahs and Ayahs, which nobody may change.
func (p *pinned) compare(st rows) difference {
	var d difference
	missing, wrong := diff(p.surahs, st.surahs, func(s sqlcdb.Surah) string { return fmt.Sprintf("Surah %d", s.ID) }, sameSurah)
	for _, s := range missing {
		d.surahs = append(d.surahs, sqlcdb.CreateSurahsParams(s))
	}
	d.wrong = wrong
	lacking, wrong := diff(p.ayahs, st.ayahs, func(a sqlcdb.Ayah) string { return key{a.SurahID, a.Number}.String() },
		func(want, got sqlcdb.Ayah) bool { return want == got })
	for _, a := range lacking {
		d.ayahs = append(d.ayahs, sqlcdb.CreateAyahsParams(a))
	}
	d.wrong = append(d.wrong, wrong...)
	return d
}

// diff finds the rows that are missing, and names those that differ or do not belong there.
func diff[T any](want, got []T, name func(T) string, same func(want, got T) bool) (missing []T, wrong []string) {
	there := make(map[string]T, len(got))
	for _, g := range got {
		there[name(g)] = g
	}
	for _, w := range want {
		n := name(w)
		g, ok := there[n]
		delete(there, n)
		if !ok {
			missing = append(missing, w)
		} else if !same(w, g) {
			wrong = append(wrong, n)
		}
	}
	for n := range there {
		wrong = append(wrong, n+" does not belong there")
	}
	return missing, wrong
}

// sameSurah leaves out the name in Latin letters, which is ours.
func sameSurah(a, b sqlcdb.Surah) bool {
	if !sameText(a.Bismillah, b.Bismillah) {
		return false
	}
	a.Bismillah, b.Bismillah, a.Name, b.Name = nil, nil, "", ""
	return a == b
}

func sameText(a, b *string) bool { return a == b || a != nil && b != nil && *a == *b }

func (p *pinned) sameSource(got sqlcdb.ArabicSource) bool {
	w := p.source
	return got.Version == w.Version && got.Name == w.Name && got.Url == w.Url && got.License == w.License &&
		got.Notice == w.Notice && got.LinesSha256 == w.LinesSha256 && got.DataFileSha256 == w.DataFileSha256
}

// check says all that is wrong with what is stored, in every table. For the text, the
// checksum over the rebuilt lines decides; the comparison says where to look, and also sees
// what is not in the lines.
func (p *pinned) check(source sqlcdb.ArabicSource, st rows) []string {
	var found []string
	if !p.sameSource(source) {
		found = append(found, "the row of the source")
	}
	d := p.compare(st)
	found = append(found, d.wrong...)
	for _, s := range d.surahs {
		found = append(found, fmt.Sprintf("Surah %d is missing", s.ID))
	}
	for _, a := range d.ayahs {
		found = append(found, key{a.SurahID, a.Number}.String()+" is missing")
	}
	found = append(found, p.checkWords(source, st)...)
	slices.Sort(found)
	if got := rebuiltSHA256(st.surahs, st.ayahs); got != linesSHA256 {
		found = append([]string{"the text has the checksum " + got}, found...)
	}
	return found
}

// checkWords looks at what is ours. While a new version is rolled out, processes of two
// releases check the same tables, and may have other words in their files. What another
// release has ingested is held against the checksum that it left, not against these files.
func (p *pinned) checkWords(source sqlcdb.ArabicSource, st rows) []string {
	if source.WordsSha256 != p.source.WordsSha256 {
		if source.WordsSha256 != st.wordsSHA256() {
			return []string{"names, meanings or sajdah notes are not those that were ingested"}
		}
		return nil
	}
	var found []string
	note := func(what string, missing int, wrong []string) {
		for _, w := range wrong {
			found = append(found, what+" "+w)
		}
		if missing > 0 {
			found = append(found, fmt.Sprintf("%s: %d missing", what, missing))
		}
	}
	names, wrong := diff(p.surahs, st.surahs, func(s sqlcdb.Surah) string { return fmt.Sprintf("Surah %d", s.ID) },
		func(a, b sqlcdb.Surah) bool { return a.Name == b.Name })
	note("name in Latin letters", len(names), wrong)
	meanings, wrong := diff(p.meanings, st.meanings, func(m sqlcdb.SurahMeaning) string { return fmt.Sprintf("Surah %d in %s", m.SurahID, m.Language) },
		func(a, b sqlcdb.SurahMeaning) bool { return a == b })
	note("meaning", len(meanings), wrong)
	sajdahs, wrong := diff(p.sajdahs, st.sajdahs, func(n sqlcdb.SajdahNote) string { return key{n.SurahID, n.AyahNumber}.String() },
		func(a, b sqlcdb.SajdahNote) bool {
			return a.Reviewed == b.Reviewed && slices.Equal(a.NotCountedBy, b.NotCountedBy)
		})
	note("sajdah", len(sajdahs), wrong)
	return found
}

// summary keeps a list short enough for a log line.
func summary(list []string) string {
	const most = 20
	if len(list) <= most {
		return strings.Join(list, ", ")
	}
	return fmt.Sprintf("%s and %d more", strings.Join(list[:most], ", "), len(list)-most)
}
