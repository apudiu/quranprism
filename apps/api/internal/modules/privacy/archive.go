package privacy

import (
	"archive/zip"
	"context"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
)

// writeArchive writes the copy of somebody's data: data.json with what every module hands out,
// as it was at one moment, and README.txt, which says in the language of the account what each
// part is. Nothing is collected in memory first.
func (s *Service) writeArchive(ctx context.Context, person uuid.UUID, to io.Writer) error {
	return db.Snapshot(ctx, s.pool, func(q *sqlcdb.Queries) error {
		u, err := q.GetUserByID(ctx, person)
		if db.IsNoRows(err) {
			return errNoSuchPerson
		}
		if err != nil {
			return fmt.Errorf("privacy: find person: %w", err)
		}
		now := s.now()
		archive := zip.NewWriter(to)
		file := func(name string) (io.Writer, error) {
			w, err := archive.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, Modified: now})
			if err != nil {
				return nil, fmt.Errorf("privacy: pack %s: %w", name, err)
			}
			return w, nil
		}
		w, err := file("data.json")
		if err != nil {
			return err
		}
		parts, err := s.all.Export(ctx, q, person, w)
		if err != nil {
			return err
		}
		if w, err = file("README.txt"); err != nil {
			return err
		}
		if _, err := io.WriteString(w, readme(u.UiLanguage, parts, now)); err != nil {
			return fmt.Errorf("privacy: pack README.txt: %w", err)
		}
		if err := archive.Close(); err != nil {
			return fmt.Errorf("privacy: pack: %w", err)
		}
		return nil
	})
}

// readme explains the parts that are there. One that has no words yet is named all the same.
func readme(language string, parts []string, at time.Time) string {
	w, ok := readmeWords[language]
	if !ok {
		language = "en"
		w = readmeWords[language]
	}
	var b strings.Builder
	b.WriteString(w.title + "\n\n" + strings.ReplaceAll(w.intro, "{date}", mailer.Date(language, at)) + "\n" + w.password + "\n\ndata.json\n" + w.file + "\n")
	for _, name := range parts {
		about := w.parts[name]
		if about == "" {
			about = w.other
		}
		b.WriteString("\n- " + name + "\n  " + about + "\n")
	}
	b.WriteString("\nQuranPrism\n")
	return b.String()
}
