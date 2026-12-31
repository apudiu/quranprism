package catalog

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts"
	"github.com/apudiu/quranprism/api/internal/modules/content"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// The import of a text runs in two steps, each in a job, each in one transaction: reading the
// file, which ends in findings, and making the segments, once everything is answered. A crash
// leaves the state before, and the job runs again.

var mappingFile = regexp.MustCompile(`^mapping-[0-9a-f]{64}\.csv$`)

// quran is what the texts are matched with: the pinned files, not the database.
var quran = sync.OnceValues(func() (*texts.Quran, error) {
	pinned, err := content.Pinned()
	if err != nil {
		return nil, err
	}
	keys, arabic := make([]texts.Key, len(pinned)), make([]string, len(pinned))
	for i, p := range pinned {
		keys[i], arabic[i] = texts.Key{Surah: p.Surah, Ayah: p.Number}, p.Text
	}
	return texts.NewQuran(keys, arabic), nil
})

// textKind only looks at the first character. Whether the file is any good, the job says.
func textKind(file string) (ending, contentType string, err error) {
	raw, err := os.ReadFile(file) //nolint:gosec // a name of ours, 20 MB at most
	if err != nil {
		return "", "", err
	}
	if strings.HasPrefix(strings.TrimLeft(string(raw[:min(len(raw), 100)]), "\uFEFF \t\r\n"), "<") {
		return ".xml", "application/xml", nil
	}
	return ".csv", "text/csv", nil
}

// TextImportArgs is the job that takes a text one step further.
type TextImportArgs struct {
	TextVersionID uuid.UUID `json:"text_version_id"`
	Step          string    `json:"step"` // the state that waits
}

// Kind names the job in the queue.
func (TextImportArgs) Kind() string { return "text_import" }

// importAttempts take more than an hour, which is longer than the store is away for.
const importAttempts = 8

// InsertOpts satisfies river.JobArgsWithInsertOpts.
func (TextImportArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{MaxAttempts: importAttempts}
}

type textImportWorker struct {
	river.WorkerDefaults[TextImportArgs]
	svc *Service
}

func (w *textImportWorker) Work(ctx context.Context, job *river.Job[TextImportArgs]) error {
	err := w.svc.importSafely(ctx, job.Args.TextVersionID)
	if errors.Is(err, errTextNotFound) || errors.Is(err, errPurged) {
		return river.JobCancel(err)
	}
	if err == nil || job.Attempt < job.MaxAttempts {
		return err
	}
	// Nobody may wait for something that does not come.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	v, readErr := w.svc.q.GetTextVersion(ctx, job.Args.TextVersionID)
	if readErr != nil {
		return errors.Join(err, readErr)
	}
	return errors.Join(err, w.svc.refuseFile(ctx, v, refusal("import_failed",
		"the import failed %d times, the last time on %s: the log of the program says why. Import the file again when that is put right", job.Attempt, time.Now().UTC().Format(time.DateTime))))
}

// importSafely makes an error of a panic, so that the last attempt can still say so.
func (s *Service) importSafely(ctx context.Context, id uuid.UUID) (err error) {
	defer func() {
		if p := recover(); p != nil {
			err = fmt.Errorf("catalog: import of the text %s: %v", id, p)
		}
	}()
	return s.importText(ctx, id)
}

func (s *Service) importText(ctx context.Context, id uuid.UUID) error {
	v, err := s.q.GetTextVersion(ctx, id)
	if v, err = held(v, err, errTextNotFound); err != nil {
		return err
	}
	if v.State != importing && v.State != building {
		return nil // done already
	}
	file, rows, err := s.readText(ctx, v)
	var no *texts.Refusal
	if errors.As(err, &no) {
		return s.refuseFile(ctx, v, no)
	}
	if err != nil {
		return err
	}
	if v.State == building {
		return s.buildText(ctx, v, rows)
	}
	return s.checkText(ctx, v, file, rows)
}

// readText gets the original and matches its rows with the Quran.
func (s *Service) readText(ctx context.Context, v sqlcdb.TextVersion) (*texts.File, []texts.Row, error) {
	q, err := quran()
	if err != nil {
		return nil, nil, err
	}
	raw, err := s.original(ctx, v.FileKey, texts.MaxFile)
	if err != nil {
		return nil, nil, err
	}
	if sum := sha256.Sum256(raw); hex.EncodeToString(sum[:]) != v.FileSha256 {
		return nil, nil, fmt.Errorf("catalog: %s is not the file that was received", v.FileKey)
	}
	file, err := texts.Read(raw)
	if err != nil {
		return nil, nil, err
	}
	rows := file.Rows
	if v.MappingKey != "" {
		if raw, err = s.original(ctx, v.MappingKey, texts.MaxMapping); err != nil {
			return nil, nil, err
		}
		m, err := texts.ReadMapping(raw, q)
		if err != nil {
			return nil, nil, err
		}
		if rows, err = m.Renumber(rows); err != nil {
			return nil, nil, err
		}
	}
	if rows, err = texts.Match(rows, q); err != nil {
		return nil, nil, err
	}
	return file, rows, texts.Readable(rows)
}

func (s *Service) original(ctx context.Context, key string, limit int64) ([]byte, error) {
	f, err := s.files.Fetch(ctx, storage.Private, key, limit)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	return os.ReadFile(f.Path())
}

var system = audit.Actor{Kind: audit.KindSystem}

func (s *Service) refuseFile(ctx context.Context, v sqlcdb.TextVersion, no *texts.Refusal) error {
	return s.write(ctx, system, func(tx db.Tx) (*change, error) {
		now, err := lockText(ctx, tx, v.ID)
		if err != nil || now.State != v.State {
			return nil, err
		}
		return refuseFile(ctx, tx, now, no)
	})
}

func refuseFile(ctx context.Context, tx db.Tx, v sqlcdb.TextVersion, no *texts.Refusal) (*change, error) {
	problems, err := json.Marshal(no.Problems)
	if err != nil {
		return nil, err
	}
	_, err = tx.SetTextUnusable(ctx, sqlcdb.SetTextUnusableParams{
		ID: v.ID, Reason: "the file cannot be used: " + no.Problems[0].Message, Problems: problems, ProblemCount: int32(no.Count),
	})
	return textChange("text_version.unusable", v.ID, map[string]any{
		"state": moved(v.State, refused), "problem": no.Problems[0].Code, "line": no.Problems[0].Line, "ayah": no.Problems[0].Ayah, "problem_count": no.Count,
	}), err
}

// versionOf joins what the file says with what was said beside it. The two may not contradict
// each other, and between them version and day have to be there (TRA-10).
func versionOf(v sqlcdb.TextVersion, f *texts.File) (string, time.Time, *texts.Refusal) {
	version, released := v.Version, v.ReleasedAt.Time
	if f.About.Version != "" {
		if version != "" && version != f.About.Version {
			return "", released, refusal("other_version", "the file says it is version %s, and %s was said beside it", f.About.Version, version)
		}
		version = f.About.Version
	}
	if !f.Released.IsZero() {
		if v.ReleasedAt.Valid && !sameDay(released, f.Released) {
			return "", released, refusal("other_version", "the file says it is of %s, and %s was said beside it", f.Released.Format(time.DateOnly), released.Format(time.DateOnly))
		}
		released = f.Released
	}
	if version == "" || released.IsZero() {
		return "", released, refusal("no_version", "the file does not say its version and the day of it: import it again and say both")
	}
	return version, released, nil
}

func sameDay(a, b time.Time) bool {
	return a.UTC().Format(time.DateOnly) == b.UTC().Format(time.DateOnly)
}

func refusal(code, format string, args ...any) *texts.Refusal {
	return &texts.Refusal{Problems: []texts.FileProblem{{Code: code, Message: fmt.Sprintf(format, args...)}}, Count: 1}
}

// rowsSHA is the same for the same texts, whatever kind of file they came in.
func rowsSHA(rows []texts.Row) string {
	h := sha256.New()
	for _, r := range rows {
		_, _ = fmt.Fprintf(h, "%s-%d\x00%s\x00%s\x00", r.Key, r.To, r.Text, r.Notes)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// maxFindings is far above what any real file has. Beyond it the file is not for us to check.
const maxFindings = 30_000

// checkText writes down what a person has to answer.
func (s *Service) checkText(ctx context.Context, v sqlcdb.TextVersion, file *texts.File, rows []texts.Row) error {
	version, released, no := versionOf(v, file)
	if no != nil {
		return s.refuseFile(ctx, v, no)
	}
	q, err := quran()
	if err != nil {
		return err
	}
	edition, err := s.Edition(ctx, v.EditionID)
	if err != nil {
		return err
	}
	language, err := s.q.GetLanguageOfEdition(ctx, v.EditionID)
	if err != nil {
		return err
	}
	earlier, err := s.q.GetEarlierRoundAnswer(ctx, v.EditionID)
	if err != nil {
		return err
	}
	found := texts.Find(rows, file.About, texts.Language{Tag: language.Tag, English: language.NameEnglish}, strings.Join(earlier, ""), q)
	sum := rowsSHA(rows)
	next := building
	err = s.write(ctx, system, func(tx db.Tx) (*change, error) {
		now, err := lockText(ctx, tx, v.ID)
		if err != nil || now.State != importing {
			return nil, err
		}
		others, err := tx.ListOtherTextVersions(ctx, sqlcdb.ListOtherTextVersionsParams{ID: v.ID, EditionID: v.EditionID, PublisherID: file.About.ID})
		if err != nil {
			return nil, err
		}
		for _, o := range others {
			if o.EditionID == v.EditionID && o.RowsSha256 == sum {
				return refuseFile(ctx, tx, now, refusal("same_text", "every text and note in it is that of version %s, which is there already", o.Version))
			}
		}
		found = append(aboutTheVersion(edition, file.About, version, others, rows), found...)
		if len(found) > maxFindings {
			return refuseFile(ctx, tx, now, refusal("too_many_findings", "%d places are unclear, which is more than anybody can check", len(found)))
		}
		if len(found) > 0 {
			next = checking
			if err := createChecks(ctx, tx, v.ID, found); err != nil {
				return nil, err
			}
		}
		about, err := json.Marshal(file.About)
		if err != nil {
			return nil, err
		}
		row, err := tx.SetTextRead(ctx, sqlcdb.SetTextReadParams{
			ID: v.ID, State: next, Version: version, ReleasedAt: pgtype.Timestamptz{Time: released, Valid: true}, Format: file.Format, About: about, Rules: texts.Rules, RowsSha256: sum,
		})
		if err != nil {
			return nil, err
		}
		return textChange("text_version.check", v.ID, map[string]any{
			"state": moved(importing, next), "released_at": released, "format": file.Format, "rules": texts.Rules, "rows_sha256": sum, "findings": len(found),
		}), s.goOn(ctx, tx, row)
	})
	return err
}

// aboutTheVersion asks whether this is the text that the Edition stands for: nothing would be
// worse than the words of one translator under the name of another.
func aboutTheVersion(e EditionView, about texts.AboutFile, version string, others []sqlcdb.ListOtherTextVersionsRow, rows []texts.Row) (found []texts.Finding) {
	known := false
	var elsewhere, same []string
	for _, o := range others {
		switch {
		case o.EditionID != e.ID:
			if !slices.Contains(elsewhere, o.EditionSlug) {
				elsewhere = append(elsewhere, o.EditionSlug)
			}
			continue
		case o.PassedAt.Valid && about.ID != "" && o.PublisherID == about.ID:
			known = true
		}
		if o.Version == version {
			same = append(same, o.Version)
		}
	}
	if !known || len(elsewhere) > 0 {
		found = append(found, texts.Finding{Kind: texts.FindIdentity, Details: texts.FindingDetails{
			Answers: []string{texts.AnswerAccept}, About: &about, Expected: e.Title + ", " + e.TranslatorName, Others: elsewhere, Texts: texts.Sample(rows),
		}})
	}
	if len(same) > 0 {
		found = append(found, texts.Finding{Kind: texts.FindVersion, Details: texts.FindingDetails{Answers: []string{texts.AnswerAccept}, About: &about, Others: same}})
	}
	return found
}

func createChecks(ctx context.Context, tx db.Tx, version uuid.UUID, found []texts.Finding) error {
	rows := make([]sqlcdb.CreateImportChecksParams, len(found))
	for i, f := range found {
		details, err := json.Marshal(f.Details)
		if err != nil {
			return err
		}
		rows[i] = sqlcdb.CreateImportChecksParams{TextVersionID: version, Position: int32(i + 1), Kind: f.Kind, Pattern: f.Pattern, Details: details}
		if f.Surah != 0 {
			rows[i].SurahID, rows[i].AyahFrom, rows[i].AyahTo = &f.Surah, &f.From, &f.To
		}
	}
	if _, err := tx.CreateImportChecks(ctx, rows); err != nil {
		return fmt.Errorf("catalog: write down the findings: %w", err)
	}
	return nil
}

// buildText makes the segments from the original and the answers, all of them or none.
func (s *Service) buildText(ctx context.Context, v sqlcdb.TextVersion, rows []texts.Row) error {
	q, err := quran()
	if err != nil {
		return err
	}
	return s.write(ctx, system, func(tx db.Tx) (*change, error) {
		now, err := lockText(ctx, tx, v.ID)
		if err != nil || now.State != building {
			return nil, err
		}
		answers, err := answersOf(ctx, tx.Queries, v.ID)
		if err != nil {
			return nil, err
		}
		segments, err := texts.Build(rows, answers, q)
		if now.Rules != texts.Rules || errors.Is(err, texts.ErrOtherRules) {
			return refuseFile(ctx, tx, now, refusal("read_differently", "this program reads the file in another way than when its questions were asked: import it again"))
		}
		if err != nil { // the same file and the same answers will not make a text the next time either
			return refuseFile(ctx, tx, now, refusal("cannot_be_made", "with these answers it makes no text: %s", err.Error()))
		}
		params := make([]sqlcdb.CreateSegmentsParams, len(segments))
		for i, g := range segments {
			runs, err := json.Marshal(g.Runs)
			if err != nil {
				return nil, err
			}
			notes, err := json.Marshal(g.Notes)
			if err != nil {
				return nil, err
			}
			params[i] = sqlcdb.CreateSegmentsParams{
				TextVersionID: v.ID, SurahID: g.Surah, AyahFrom: g.From, AyahTo: g.To, Raw: g.Raw, NotesRaw: g.NotesRaw, Runs: runs, Notes: notes,
				Spoken: g.Spoken, RawSha256: g.RawSHA, SpokenSha256: g.SpokenSHA, SpokenWithoutAddedSha256: g.SpokenWithoutAdded,
			}
		}
		if _, err := tx.CreateSegments(ctx, params); err != nil {
			return nil, fmt.Errorf("catalog: write the segments: %w", err)
		}
		open, err := toCompare(ctx, tx, now, q)
		if err != nil {
			return nil, err
		}
		row, err := tx.SetTextBuilt(ctx, sqlcdb.SetTextBuiltParams{ID: v.ID, SegmentCount: int32(len(segments)), SegmentsSha256: texts.Whole(segments)})
		if err != nil {
			return nil, err
		}
		// What is read back now is what will be served: it has to be what was meant.
		wrong, err := wrongInText(ctx, tx.Queries, row)
		if err != nil {
			return nil, err
		}
		if len(wrong) > 0 {
			return nil, fmt.Errorf("catalog: the segments are not what was written: %s", summary(wrong))
		}
		return textChange("text_version.build", v.ID, map[string]any{
			"state": moved(building, draft), "segments": len(segments), "segments_sha256": row.SegmentsSha256, "surahs_to_compare": open,
		}), nil
	})
}
