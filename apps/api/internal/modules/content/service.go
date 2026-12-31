// Package content holds the Arabic text of the Quran and what belongs to it: the Surahs,
// the Ayahs, Juz and Hizb, and the sajdah marks. It comes from the pinned files only, is
// checked every day, compared again in each answer, and not served while anything about it
// is wrong (CON-1 to CON-10, CMP-6).
package content

import (
	"context"
	"fmt"
	"log/slog"
	"sync/atomic"

	"github.com/jackc/pgx/v5/pgxpool"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// Service reads the text and checks it. It has no way to change it.
type Service struct {
	q     *sqlcdb.Queries
	pool  *pgxpool.Pool
	audit *audit.Service
	log   *slog.Logger

	// checked is false until a check could run in this process, and after one that could not.
	// What the checks of all processes found is in the row of the source.
	checked atomic.Bool
}

// NewService is the fx constructor.
func NewService(q *sqlcdb.Queries, pool *pgxpool.Pool, auditSvc *audit.Service, log *slog.Logger) *Service {
	return &Service{q: q, pool: pool, audit: auditSvc, log: log}
}

// served refuses while a check has failed, or as long as there was none.
func (s *Service) served(ctx context.Context) error {
	if !s.checked.Load() {
		return errNotServed
	}
	ok, err := s.q.IsArabicServed(ctx)
	if err != nil && !db.IsNoRows(err) {
		return fmt.Errorf("content: served: %w", err)
	}
	if !ok {
		return errNotServed
	}
	return nil
}

// open is served, and gives the pinned text to compare the answer with.
func (s *Service) open(ctx context.Context) (*pinned, error) {
	if err := s.served(ctx); err != nil {
		return nil, err
	}
	return load()
}

// compared stands between an answer and the caller: when anything in it is wrong, the text
// is closed at once, and nobody gets the answer.
func (s *Service) compared(ctx context.Context, wrong []string) error {
	if len(wrong) == 0 {
		return nil
	}
	s.log.ErrorContext(ctx, "an answer did not have the pinned Arabic text and was held back; the text is closed", "findings", summary(wrong))
	s.refuse(ctx, wrong)
	return errNotServed
}

// Surahs are all 114.
func (s *Service) Surahs(ctx context.Context, language string) ([]Surah, error) {
	p, err := s.open(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.q.ListSurahs(ctx, language)
	if err != nil {
		return nil, fmt.Errorf("content: surahs: %w", err)
	}
	out := make([]Surah, len(rows))
	for i, r := range rows {
		out[i] = surahOf(sqlcdb.GetSurahRow(r))
	}
	return out, s.compared(ctx, p.wrongSurahs(1, surahCount, out))
}

// Surah is one of them.
func (s *Service) Surah(ctx context.Context, id int16, language string) (Surah, error) {
	p, err := s.open(ctx)
	if err != nil {
		return Surah{}, err
	}
	if p.length(id) == 0 {
		return Surah{}, errSurahNotFound
	}
	row, err := s.q.GetSurah(ctx, sqlcdb.GetSurahParams{ID: id, Language: language})
	if err != nil && !db.IsNoRows(err) {
		return Surah{}, fmt.Errorf("content: surah: %w", err)
	}
	out := surahOf(row)
	return out, s.compared(ctx, p.wrongSurahs(id, id, []Surah{out}))
}

// Ayahs are the text of a Surah, and what stands before it.
func (s *Service) Ayahs(ctx context.Context, surah int16) (AyahList, error) {
	head, err := s.Surah(ctx, surah, string(user.DefaultUILanguage))
	if err != nil {
		return AyahList{}, err
	}
	items, err := s.ayahs(ctx, surah, 1, head.AyahCount, nil)
	return AyahList{Bismillah: head.Bismillah, Items: items, Source: credit}, err
}

// Ayah is one of them.
func (s *Service) Ayah(ctx context.Context, surah, number int16) (Ayah, error) {
	p, err := s.open(ctx)
	if err != nil {
		return Ayah{}, err
	}
	switch n := p.length(surah); {
	case n == 0:
		return Ayah{}, errSurahNotFound
	case number < 1 || number > n:
		return Ayah{}, errAyahNotFound
	}
	items, err := s.ayahs(ctx, surah, number, number, &number)
	if err != nil {
		return Ayah{}, err
	}
	return items[0], nil
}

// ayahs have to be exactly those from one number to another.
func (s *Service) ayahs(ctx context.Context, surah, from, to int16, only *int16) ([]Ayah, error) {
	p, err := load()
	if err != nil {
		return nil, err
	}
	rows, err := s.q.ListAyahsOfSurah(ctx, sqlcdb.ListAyahsOfSurahParams{SurahID: surah, Number: only})
	if err != nil {
		return nil, fmt.Errorf("content: ayahs: %w", err)
	}
	out := make([]Ayah, len(rows))
	for i, r := range rows {
		out[i] = ayahOf(r)
	}
	return out, s.compared(ctx, p.wrongAyahs(surah, from, to, out))
}

// Juz are the thirty parts.
func (s *Service) Juz(ctx context.Context) ([]Juz, error) {
	if err := s.served(ctx); err != nil {
		return nil, err
	}
	rows, err := s.q.ListJuz(ctx)
	if err != nil {
		return nil, fmt.Errorf("content: juz: %w", err)
	}
	out := make([]Juz, len(rows))
	for i, r := range rows {
		out[i] = Juz{
			Number: r.Juz, SurahFrom: r.SurahFrom, AyahFrom: r.AyahFrom, SurahTo: r.SurahTo, AyahTo: r.AyahTo, AyahCount: r.AyahCount,
		}
	}
	return out, nil
}

// length is the number of Ayahs in a Surah, or 0 when there is no such Surah.
func (p *pinned) length(surah int16) int16 {
	if surah < 1 || surah > surahCount {
		return 0
	}
	return p.surahs[surah-1].AyahCount
}

// wrongSurahs names what differs from the pinned Surahs in an answer that should have those
// from one to another. It compares what goes out, not what was read: a mark can be lost on
// the way as well.
func (p *pinned) wrongSurahs(from, to int16, got []Surah) (wrong []string) {
	if len(got) != int(to-from+1) {
		return []string{fmt.Sprintf("%d Surahs in the answer, not %d", len(got), to-from+1)}
	}
	for i, g := range got {
		w := p.surahs[int(from)-1+i]
		if g.ID != w.ID || g.NameArabic != w.NameArabic || g.RevelationPlace != w.RevelationPlace ||
			g.RevelationOrder != w.RevelationOrder || g.AyahCount != w.AyahCount ||
			!sameText(g.Bismillah, w.Bismillah) || g.BismillahPrefix != (w.Bismillah != nil) {
			wrong = append(wrong, fmt.Sprintf("Surah %d", w.ID))
		}
	}
	return wrong
}

// wrongAyahs is the same for Ayahs of one Surah.
func (p *pinned) wrongAyahs(surah, from, to int16, got []Ayah) (wrong []string) {
	if len(got) != int(to-from+1) {
		return []string{fmt.Sprintf("%d Ayahs in the answer for %d:%d-%d", len(got), surah, from, to)}
	}
	for i, g := range got {
		k := key{surah, from + int16(i)}
		w := p.at[k]
		if g.Surah != k.surah || g.Number != k.ayah || g.Text != w.Text || g.Ordinal != w.Ordinal ||
			g.Juz != w.Juz || g.Hizb != w.Hizb || g.HizbQuarter != w.HizbQuarter || (g.Sajdah != nil) != p.sajdah[k] {
			wrong = append(wrong, k.String())
		}
	}
	return wrong
}
