package content

import (
	"context"
	"errors"
	"fmt"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// Ingested says how many rows an ingest added, changed or took away. All zero when there
// was nothing to do.
type Ingested struct{ Surahs, Ayahs, Words, SajdahNotes int64 }

// Ingest brings the tables in line with the files of this program. It adds what is missing.
// A Surah or an Ayah that is there and differs is never changed: then it refuses and
// changes nothing at all (CMP-6). Only our own words follow the files: names in Latin
// letters, their meanings, and the notes on sajdah.
//
// It ends with a check, also when it refused: then the text has to be closed now and not
// after the check of the next day. And when it repaired something, to be opened.
func (s *Service) Ingest(ctx context.Context) (Ingested, error) {
	var done Ingested
	p, err := load()
	if err != nil {
		return done, err
	}
	err = db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error { return p.ingest(ctx, q, &done) })
	if err != nil {
		done = Ingested{}
	}
	return done, errors.Join(err, s.Check(ctx))
}

func (p *pinned) ingest(ctx context.Context, q *sqlcdb.Queries, done *Ingested) error {
	if err := q.LockIngest(ctx); err != nil { // two deployments at once
		return fmt.Errorf("content: lock: %w", err)
	}
	if err := p.ingestSource(ctx, q); err != nil {
		return err
	}
	st, err := readStored(ctx, q)
	if err != nil {
		return err
	}
	d := p.compare(st)
	if len(d.wrong) > 0 {
		return fmt.Errorf("content: refused, because what is stored differs from the pinned text: %s", summary(d.wrong))
	}
	if done.Surahs, err = q.CreateSurahs(ctx, d.surahs); err != nil {
		return fmt.Errorf("content: surahs: %w", err)
	}
	if done.Ayahs, err = q.CreateAyahs(ctx, d.ayahs); err != nil {
		return fmt.Errorf("content: ayahs: %w", err)
	}
	if err := p.ingestWords(ctx, q, st, done); err != nil {
		return err
	}
	// Not trusted, but read back: from the tables to the pinned checksum.
	source, err := q.LockArabicSource(ctx)
	if err != nil {
		return fmt.Errorf("content: source: %w", err)
	}
	if st, err = readStored(ctx, q); err != nil {
		return err
	}
	if found := p.check(source, st); len(found) > 0 {
		return fmt.Errorf("content: what was written is not the pinned text: %s", summary(found))
	}
	return nil
}

func (p *pinned) ingestSource(ctx context.Context, q *sqlcdb.Queries) error {
	want := p.source
	there, err := q.LockArabicSource(ctx)
	if db.IsNoRows(err) {
		err = q.CreateArabicSource(ctx, sqlcdb.CreateArabicSourceParams{
			Version: want.Version, Name: want.Name, Url: want.Url, License: want.License, Notice: want.Notice,
			LinesSha256: want.LinesSha256, DataFileSha256: want.DataFileSha256, WordsSha256: want.WordsSha256,
		})
		if err != nil {
			return fmt.Errorf("content: source: %w", err)
		}
		return nil
	}
	if err != nil {
		return fmt.Errorf("content: source: %w", err)
	}
	if !p.sameSource(there) {
		return fmt.Errorf("content: refused, because the database holds release %s, or its row was changed; a new release needs a migration", there.Version)
	}
	if err := q.SetArabicWords(ctx, want.WordsSha256); err != nil {
		return fmt.Errorf("content: source: %w", err)
	}
	return nil
}

// ingestWords writes what is ours, and takes away what the files do not have.
func (p *pinned) ingestWords(ctx context.Context, q *sqlcdb.Queries, st rows, done *Ingested) error {
	add := func(to *int64, n int64, err error) error {
		if err != nil {
			return fmt.Errorf("content: names, meanings and notes: %w", err)
		}
		*to += n
		return nil
	}
	type meaning struct {
		surah    int16
		language string
	}
	meanings := map[meaning]bool{}
	for _, s := range p.surahs {
		n, err := q.RenameSurah(ctx, sqlcdb.RenameSurahParams{ID: s.ID, Name: s.Name})
		if err := add(&done.Words, n, err); err != nil {
			return err
		}
	}
	for _, m := range p.meanings {
		meanings[meaning{m.SurahID, m.Language}] = true
		n, err := q.PutSurahMeaning(ctx, sqlcdb.PutSurahMeaningParams(m))
		if err := add(&done.Words, n, err); err != nil {
			return err
		}
	}
	for _, m := range st.meanings {
		if meanings[meaning{m.SurahID, m.Language}] {
			continue
		}
		n, err := q.DeleteSurahMeaning(ctx, sqlcdb.DeleteSurahMeaningParams{SurahID: m.SurahID, Language: m.Language})
		if err := add(&done.Words, n, err); err != nil {
			return err
		}
	}
	for _, x := range p.sajdahs {
		n, err := q.PutSajdahNote(ctx, sqlcdb.PutSajdahNoteParams(x))
		if err := add(&done.SajdahNotes, n, err); err != nil {
			return err
		}
	}
	for _, x := range st.sajdahs {
		if p.sajdah[key{x.SurahID, x.AyahNumber}] {
			continue
		}
		n, err := q.DeleteSajdahNote(ctx, sqlcdb.DeleteSajdahNoteParams{SurahID: x.SurahID, AyahNumber: x.AyahNumber})
		if err := add(&done.SajdahNotes, n, err); err != nil {
			return err
		}
	}
	return nil
}

func readStored(ctx context.Context, q *sqlcdb.Queries) (rows, error) {
	var st rows
	var errs [4]error
	st.surahs, errs[0] = q.ListStoredSurahs(ctx)
	st.ayahs, errs[1] = q.ListStoredAyahs(ctx)
	st.meanings, errs[2] = q.ListStoredMeanings(ctx)
	st.sajdahs, errs[3] = q.ListStoredSajdahNotes(ctx)
	if err := errors.Join(errs[:]...); err != nil {
		return rows{}, fmt.Errorf("content: read what is stored: %w", err)
	}
	return st, nil
}
