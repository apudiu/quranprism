// Package content holds the Arabic text of the Quran and what belongs to it: the Surahs,
// the Ayahs, Juz and Hizb, and the sajdah marks. It comes from the pinned files only, is
// checked every day, and is not served while a check fails (CON-1 to CON-10, CMP-6).
package content

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5/pgxpool"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// Service reads the text and checks it. It has no way to change it.
type Service struct {
	q     *sqlcdb.Queries
	pool  *pgxpool.Pool
	audit *audit.Service
	log   *slog.Logger
}

// NewService is the fx constructor.
func NewService(q *sqlcdb.Queries, pool *pgxpool.Pool, auditSvc *audit.Service, log *slog.Logger) *Service {
	return &Service{q: q, pool: pool, audit: auditSvc, log: log}
}

// Check compares the tables with the pinned text and writes down the result, which every
// process reads before it serves any of it. An error means that it could not check. Then
// the last result stays.
func (s *Service) Check(ctx context.Context) error {
	p, err := load()
	if err != nil {
		return err
	}
	return db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		// Two checks at once would both report the same finding.
		source, err := q.LockArabicSource(ctx)
		if db.IsNoRows(err) {
			s.log.ErrorContext(ctx, "the Arabic text is not in the database and is not served: run `qp content:ingest`")
			return nil
		}
		if err != nil {
			return fmt.Errorf("content: source: %w", err)
		}
		st, err := readStored(ctx, q)
		if err != nil {
			return err
		}
		found := p.check(st)
		if len(found) > 0 {
			s.log.ErrorContext(ctx, "the Arabic text is not the pinned one and is not served", "findings", summary(found), "count", len(found))
		}
		if (len(found) > 0) == source.RefusedSince.Valid {
			return nil
		}

		action, changes := "content.check_pass", map[string]any(nil)
		if len(found) > 0 {
			action, changes = "content.check_fail", map[string]any{"findings": summary(found), "count": len(found)}
		}
		if err := q.SetArabicFindings(ctx, sqlcdb.SetArabicFindingsParams{Findings: append([]string{}, found...), Refused: len(found) > 0}); err != nil {
			return fmt.Errorf("content: write down the findings: %w", err)
		}
		return s.audit.RecordTx(ctx, q, audit.Params{
			Actor: audit.Actor{Kind: audit.KindSystem}, Action: action, SubjectType: "arabic_source", Changes: changes,
		})
	})
}

// served refuses while a check has failed, or when there is no text yet.
func (s *Service) served(ctx context.Context) error {
	ok, err := s.q.IsArabicServed(ctx)
	if err != nil && !db.IsNoRows(err) {
		return fmt.Errorf("content: served: %w", err)
	}
	if !ok {
		return errNotServed
	}
	return nil
}

func (s *Service) surahs(ctx context.Context, language string) ([]sqlcdb.ListSurahsRow, error) {
	if err := s.served(ctx); err != nil {
		return nil, err
	}
	rows, err := s.q.ListSurahs(ctx, language)
	if err != nil {
		return nil, fmt.Errorf("content: surahs: %w", err)
	}
	return rows, nil
}

func (s *Service) surah(ctx context.Context, id int16, language string) (sqlcdb.GetSurahRow, error) {
	if err := s.served(ctx); err != nil {
		return sqlcdb.GetSurahRow{}, err
	}
	row, err := s.q.GetSurah(ctx, sqlcdb.GetSurahParams{ID: id, Language: language})
	if db.IsNoRows(err) {
		return row, errSurahNotFound
	}
	if err != nil {
		return row, fmt.Errorf("content: surah: %w", err)
	}
	return row, nil
}

// ayahs are those of a Surah, or the one that number names.
func (s *Service) ayahs(ctx context.Context, surah int16, number *int16) ([]sqlcdb.ListAyahsOfSurahRow, error) {
	if err := s.served(ctx); err != nil {
		return nil, err
	}
	rows, err := s.q.ListAyahsOfSurah(ctx, sqlcdb.ListAyahsOfSurahParams{SurahID: surah, Number: number})
	if err != nil {
		return nil, fmt.Errorf("content: ayahs: %w", err)
	}
	return rows, nil
}

func (s *Service) juz(ctx context.Context) ([]sqlcdb.ListJuzRow, error) {
	if err := s.served(ctx); err != nil {
		return nil, err
	}
	rows, err := s.q.ListJuz(ctx)
	if err != nil {
		return nil, fmt.Errorf("content: juz: %w", err)
	}
	return rows, nil
}
