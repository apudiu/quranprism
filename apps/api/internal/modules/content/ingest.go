package content

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// Ingested says what an ingest added or changed. All zero when there was nothing to do.
type Ingested struct{ Surahs, Ayahs, Names, SajdahNotes int64 }

// Ingest brings the tables in line with the files of this program. It adds what is missing.
// A Surah or an Ayah that is there and differs is never changed: then it refuses and
// changes nothing at all (CMP-6). Only our own words follow the files: names in Latin
// letters, their meanings, and the notes on sajdah.
func Ingest(ctx context.Context, pool *pgxpool.Pool) (Ingested, error) {
	var done Ingested
	p, err := load()
	if err != nil {
		return done, err
	}
	err = db.InTx(ctx, pool, func(q *sqlcdb.Queries) error {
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
		missing, wrong := p.compare(st)
		if len(wrong) > 0 {
			return fmt.Errorf("content: refused, because what is stored differs from the pinned text: %s", summary(wrong))
		}
		if done.Surahs, err = q.CreateSurahs(ctx, missing.surahs); err != nil {
			return fmt.Errorf("content: surahs: %w", err)
		}
		if done.Ayahs, err = q.CreateAyahs(ctx, missing.ayahs); err != nil {
			return fmt.Errorf("content: ayahs: %w", err)
		}
		if err := p.ingestOurWords(ctx, q, &done); err != nil {
			return err
		}
		// Not trusted, but read back: from the tables to the pinned checksum.
		if st, err = readStored(ctx, q); err != nil {
			return err
		}
		if found := p.check(st); len(found) > 0 {
			return fmt.Errorf("content: what was written is not the pinned text: %s", summary(found))
		}
		return nil
	})
	if err != nil {
		return Ingested{}, err
	}
	return done, nil
}

func (p *pinned) ingestSource(ctx context.Context, q *sqlcdb.Queries) error {
	there, err := q.LockArabicSource(ctx)
	if db.IsNoRows(err) {
		err = q.CreateArabicSource(ctx, sqlcdb.CreateArabicSourceParams{
			Version: Version, Name: "Tanzil Quran Text (Uthmani)", Url: "https://tanzil.net",
			License: "Creative Commons Attribution 3.0", Notice: p.notice,
			LinesSha256: linesSHA256, DataFileSha256: dataFileSHA256,
		})
		if err != nil {
			return fmt.Errorf("content: source: %w", err)
		}
		return nil
	}
	if err != nil {
		return fmt.Errorf("content: source: %w", err)
	}
	if there.Version != Version || there.LinesSha256 != linesSHA256 || there.DataFileSha256 != dataFileSHA256 {
		return fmt.Errorf("content: refused, because the database holds release %s with other checksums; a new release needs a migration", there.Version)
	}
	return nil
}

func (p *pinned) ingestOurWords(ctx context.Context, q *sqlcdb.Queries, done *Ingested) error {
	count := func(to *int64, what string) func(int64, error) error {
		return func(n int64, err error) error {
			if err != nil {
				return fmt.Errorf("content: %s: %w", what, err)
			}
			*to += n
			return nil
		}
	}
	names, notes := count(&done.Names, "names"), count(&done.SajdahNotes, "sajdah notes")
	for _, s := range p.surahs {
		if err := names(q.RenameSurah(ctx, sqlcdb.RenameSurahParams{ID: s.ID, Name: s.Name})); err != nil {
			return err
		}
	}
	for _, m := range p.meanings {
		if err := names(q.PutSurahMeaning(ctx, sqlcdb.PutSurahMeaningParams(m))); err != nil {
			return err
		}
	}
	for _, n := range p.sajdahs {
		if err := notes(q.PutSajdahNote(ctx, sqlcdb.PutSajdahNoteParams(n))); err != nil {
			return err
		}
	}
	return nil
}

// stored is the Arabic text as the tables have it.
type stored struct {
	surahs []sqlcdb.Surah
	ayahs  []sqlcdb.Ayah
}

func readStored(ctx context.Context, q *sqlcdb.Queries) (stored, error) {
	surahs, err1 := q.ListStoredSurahs(ctx)
	ayahs, err2 := q.ListStoredAyahs(ctx)
	if err := errors.Join(err1, err2); err != nil {
		return stored{}, fmt.Errorf("content: read what is stored: %w", err)
	}
	return stored{surahs, ayahs}, nil
}

// toAdd are rows in the shape in which they are written.
type toAdd struct {
	surahs []sqlcdb.CreateSurahsParams
	ayahs  []sqlcdb.CreateAyahsParams
}

// compare finds what the tables lack, and names what is there and differs.
func (p *pinned) compare(st stored) (missing toAdd, wrong []string) {
	surahs := make(map[int16]sqlcdb.Surah, len(st.surahs))
	for _, s := range st.surahs {
		surahs[s.ID] = s
	}
	for _, want := range p.surahs {
		got, ok := surahs[want.ID]
		if !ok {
			missing.surahs = append(missing.surahs, sqlcdb.CreateSurahsParams(want))
		} else if !sameSurah(got, want) {
			wrong = append(wrong, fmt.Sprintf("Surah %d", want.ID))
		}
	}
	ayahs := make(map[key]sqlcdb.Ayah, len(st.ayahs))
	for _, a := range st.ayahs {
		ayahs[key{a.SurahID, a.Number}] = a
	}
	for _, want := range p.ayahs {
		k := key{want.SurahID, want.Number}
		got, ok := ayahs[k]
		delete(ayahs, k)
		if !ok {
			missing.ayahs = append(missing.ayahs, sqlcdb.CreateAyahsParams(want))
		} else if got != want || hexSHA256([]byte(got.Text)) != got.Sha256 {
			wrong = append(wrong, k.String())
		}
	}
	for k := range ayahs {
		wrong = append(wrong, k.String()+" does not exist")
	}
	return missing, wrong
}

// sameSurah leaves out the name in Latin letters, which is ours.
func sameSurah(a, b sqlcdb.Surah) bool {
	if (a.Bismillah == nil) != (b.Bismillah == nil) || a.Bismillah != nil && *a.Bismillah != *b.Bismillah {
		return false
	}
	a.Bismillah, b.Bismillah, a.Name, b.Name = nil, nil, "", ""
	return a == b
}

// check says all that is wrong with what is stored. The checksum over the rebuilt lines
// decides; the comparison says where to look, and also sees what is not in the lines.
func (p *pinned) check(st stored) []string {
	missing, found := p.compare(st)
	for _, s := range missing.surahs {
		found = append(found, fmt.Sprintf("Surah %d is missing", s.ID))
	}
	for _, a := range missing.ayahs {
		found = append(found, key{a.SurahID, a.Number}.String()+" is missing")
	}
	slices.Sort(found)
	if got := rebuiltSHA256(st.surahs, st.ayahs); got != linesSHA256 {
		found = append([]string{"the text has the checksum " + got}, found...)
	}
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
