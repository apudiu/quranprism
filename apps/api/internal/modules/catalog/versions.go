package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
)

// The states of a text version, beside draft, published, refused and withdrawn. The migration
// says how one leads to another.
const (
	importing = "importing"
	checking  = "checking"
	building  = "building"
)

// TextImport says about a file what the file itself may not say.
type TextImport struct {
	RetrievedOn string `query:"retrieved_on" required:"true" format:"date" doc:"The day on which it was got from the publisher."`
	Version     string `query:"version" maxLength:"60" doc:"The publisher's version. Needed when the file does not say it."`
	ReleasedOn  string `query:"released_on" format:"date" doc:"The day of that version. Needed when the file does not say it."`
	Mapping     string `query:"mapping" maxLength:"80" doc:"What uploading the mapping answered. Only for an Edition that counts its Ayahs in another way."`
}

// TextVersionView is a text version as staff see it.
type TextVersionView struct {
	ID              uuid.UUID           `json:"id" format:"uuid"`
	EditionID       uuid.UUID           `json:"edition_id" format:"uuid"`
	EditionSlug     string              `json:"edition_slug"`
	State           string              `json:"state" enum:"importing,checking,building,draft,published,withdrawn,refused" doc:"importing and building: a job is at it, ask again. checking: findings wait for answers."`
	Version         string              `json:"version" doc:"The publisher's. Empty until the file is read."`
	ReleasedAt      *time.Time          `json:"released_at" doc:"By the publisher. The newest text is the one released last."`
	RetrievedOn     string              `json:"retrieved_on" format:"date"`
	Format          string              `json:"format" doc:"quranenc_csv, quranenc_xml or plain_csv."`
	About           texts.AboutFile     `json:"about" doc:"What the file says of itself."`
	FileBytes       int64               `json:"file_bytes"`
	FileSHA256      string              `json:"file_sha256"`
	HasMapping      bool                `json:"has_mapping"`
	Findings        int64               `json:"findings"`
	OpenFindings    int64               `json:"open_findings"`
	SurahsToCompare int64               `json:"surahs_to_compare" doc:"How many Surahs somebody still has to compare with the publisher's own page."`
	Problems        []texts.FileProblem `json:"problems" doc:"Why the file cannot be used: the first hundred, and in a list the first five."`
	ProblemCount    int32               `json:"problem_count"`
	SegmentCount    int32               `json:"segment_count"`
	SHA256          string              `json:"sha256" doc:"Over all segments. Empty until they are there."`
	PassedAt        *time.Time          `json:"passed_at" doc:"When the import check was done."`
	CheckedAt       *time.Time          `json:"checked_at" doc:"When all fingerprints were right the last time."`
	Reason          string              `json:"reason" doc:"Why it was refused or withdrawn."`
	DecidedBy       *uuid.UUID          `json:"decided_by" format:"uuid" doc:"Who published, refused or withdrew it last. Null: the program, or somebody who is gone."`
	DecidedByName   *string             `json:"decided_by_name"`
	DecidedAt       *time.Time          `json:"decided_at"`
	CreatedBy       *uuid.UUID          `json:"created_by" format:"uuid"`
	CreatedByName   *string             `json:"created_by_name"`
	CreatedAt       time.Time           `json:"created_at"`
}

func textVersionView(r sqlcdb.ListTextVersionsRow) TextVersionView {
	v := r.TextVersion
	out := TextVersionView{
		ID: v.ID, EditionID: v.EditionID, EditionSlug: r.EditionSlug, State: v.State, Version: v.Version, ReleasedAt: timeOrNil(v.ReleasedAt),
		RetrievedOn: v.RetrievedOn.Time.Format(time.DateOnly), Format: v.Format, FileBytes: v.FileBytes, FileSHA256: v.FileSha256,
		HasMapping: v.MappingKey != "", Findings: r.Findings, OpenFindings: r.OpenFindings, SurahsToCompare: r.SurahsToCompare, Problems: []texts.FileProblem{}, ProblemCount: v.ProblemCount,
		SegmentCount: v.SegmentCount, SHA256: v.SegmentsSha256, PassedAt: timeOrNil(v.PassedAt), CheckedAt: timeOrNil(v.CheckedAt), Reason: v.Reason,
		DecidedBy: idOrNil(v.DecidedBy), DecidedByName: r.DecidedByName, DecidedAt: timeOrNil(v.DecidedAt),
		CreatedBy: idOrNil(v.CreatedBy), CreatedByName: r.CreatedByName, CreatedAt: v.CreatedAt,
	}
	// Both are written by this program alone, and only for people to read.
	_ = json.Unmarshal(v.About, &out.About)
	_ = json.Unmarshal(v.Problems, &out.Problems)
	return out
}

// TextVersionFilter narrows the list.
type TextVersionFilter struct {
	EditionID param.ID `query:"edition_id" format:"uuid"`
	State     string   `query:"state" enum:"importing,checking,building,draft,published,withdrawn,refused"`
}

// TextVersions lists them, those released last first.
func (s *Service) TextVersions(ctx context.Context, page pagination.Query, f TextVersionFilter) ([]TextVersionView, int64, error) {
	rows, err := s.q.ListTextVersions(ctx, sqlcdb.ListTextVersionsParams{
		EditionID: orNull(f.EditionID.Ptr()), State: textOrNil(f.State), PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := viewed(rows, textVersionView, func(r sqlcdb.ListTextVersionsRow) int64 { return r.Total })
	for i := range items { // a hundred versions with a hundred problems each are no list any more
		items[i].Problems = items[i].Problems[:min(5, len(items[i].Problems))]
	}
	return items, total, err
}

// TextVersion is one of them.
func (s *Service) TextVersion(ctx context.Context, id uuid.UUID) (TextVersionView, error) {
	rows, err := s.q.ListTextVersions(ctx, sqlcdb.ListTextVersionsParams{ID: given(id), PageLimit: 1})
	row, err := found(rows, err, errTextNotFound)
	if err != nil {
		return TextVersionView{}, err
	}
	return textVersionView(row), nil
}

// ImportedText is the answer to a file.
type ImportedText struct {
	TextVersion  TextVersionView `json:"text_version"`
	AlreadyThere bool            `json:"already_there" doc:"This very file was imported before, and nothing was changed."`
}

// received is a file on our disk. The caller closes it.
func received(body io.Reader, limit int64) (*storage.File, error) {
	from := &receiving{Reader: body}
	f, err := storage.Receive(from, limit)
	switch {
	case errors.Is(err, storage.ErrTooLarge):
		return nil, errTextTooLarge
	case err != nil && from.failed:
		return nil, errUploadBroken
	case err == nil && f.Size == 0:
		return nil, errors.Join(errTextEmpty, f.Close())
	}
	return f, err
}

// pastDay is a day that has been, or has begun somewhere on the Earth.
func pastDay(field, s string) (pgtype.Date, error) {
	day, err := dayOf(field, s)
	if err == nil && day.Time.After(time.Now().AddDate(0, 0, 1)) {
		err = httperr.Invalid(field, "this day has not been yet")
	}
	return day, err
}

// mappingName is what an uploaded mapping is called.
func mappingName(sha string) string { return "mapping-" + sha + ".csv" }

// ImportText takes a file of a publisher (ADM-5). It only stores it: a job reads it.
func (s *Service) ImportText(ctx context.Context, who audit.Actor, edition uuid.UUID, about TextImport, body io.Reader) (ImportedText, error) {
	retrieved, err := pastDay("retrieved_on", about.RetrievedOn)
	if err != nil {
		return ImportedText{}, err
	}
	var released pgtype.Timestamptz
	if about.ReleasedOn != "" {
		day, err := pastDay("released_on", about.ReleasedOn)
		if err != nil {
			return ImportedText{}, err
		}
		released = pgtype.Timestamptz{Time: day.Time, Valid: true}
	}
	if _, err := s.Edition(ctx, edition); err != nil { // before the whole file is received
		return ImportedText{}, err
	}
	f, err := received(body, texts.MaxFile)
	if err != nil {
		return ImportedText{}, err
	}
	defer func() { _ = f.Close() }()
	ending, contentType, err := textKind(f.Path())
	if err != nil {
		return ImportedText{}, err
	}
	out := ImportedText{}
	var id uuid.UUID
	err = s.write(ctx, who, func(tx db.Tx) (*change, error) {
		e, err := lockEditionFirst(ctx, tx, edition)
		if err != nil {
			return nil, err
		}
		there, err := tx.FindTextFile(ctx, sqlcdb.FindTextFileParams{EditionID: edition, FileSha256: f.SHA256})
		if err != nil {
			return nil, err
		}
		if len(there) > 0 {
			id, out.AlreadyThere = there[0].ID, true
			return nil, s.goOn(ctx, tx, there[0])
		}
		p := sqlcdb.CreateTextVersionParams{
			EditionID: edition, FileKey: TextFiles(edition) + f.SHA256 + ending, FileBytes: f.Size, FileSha256: f.SHA256,
			RetrievedOn: retrieved, Version: strings.TrimSpace(about.Version), ReleasedAt: released, CreatedBy: actorID(who),
		}
		if p.MappingKey, err = s.mappingFor(ctx, e, about.Mapping); err != nil {
			return nil, err
		}
		// While the Source is locked: a purge would not find it otherwise.
		if err := s.files.Put(ctx, storage.Private, p.FileKey, f, storage.PutOptions{ContentType: contentType}); err != nil {
			return nil, storeError(err)
		}
		row, err := tx.CreateTextVersion(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		return textChange("text_version.import", id, map[string]any{
			"edition": e.Slug, "file_sha256": f.SHA256, "file_bytes": f.Size, "retrieved_on": about.RetrievedOn, "mapping": about.Mapping,
		}), s.goOn(ctx, tx, row)
	})
	if err != nil {
		return ImportedText{}, err
	}
	out.TextVersion, err = s.TextVersion(ctx, id)
	return out, err
}

// goOn queues the job when a file waits for one. A second one at the same time is not taken.
func (s *Service) goOn(ctx context.Context, tx db.Tx, v sqlcdb.TextVersion) error {
	if v.State != importing && v.State != building {
		return nil
	}
	return s.queueOnce(ctx, tx, TextImportArgs{TextVersionID: v.ID, Step: v.State})
}

// mappingFor wants a mapping for an Edition with a numbering of its own, and only there (TRA-13).
func (s *Service) mappingFor(ctx context.Context, e sqlcdb.Edition, name string) (string, error) {
	if e.Numbering == "standard" {
		if name != "" {
			return "", httperr.Invalid("mapping", "this Edition counts the Ayahs as we do and needs no mapping")
		}
		return "", nil
	}
	if name == "" {
		return "", errMappingMissing
	}
	if !mappingFile.MatchString(name) {
		return "", errMappingUnknown
	}
	key := TextFiles(e.ID) + name
	_, err := s.files.Head(ctx, storage.Private, key)
	if errors.Is(err, storage.ErrNotFound) {
		return "", errMappingUnknown
	}
	return key, storeError(err)
}

// TextMapping names an uploaded mapping for the import that follows.
type TextMapping struct {
	Mapping string `json:"mapping" doc:"What the import has to say in its parameter of the same name."`
}

// ReceiveMapping stores the file that says which of our Ayahs a publisher's Ayah is.
func (s *Service) ReceiveMapping(ctx context.Context, edition uuid.UUID, body io.Reader) (TextMapping, error) {
	if _, err := s.Edition(ctx, edition); err != nil {
		return TextMapping{}, err
	}
	f, err := received(body, texts.MaxMapping)
	if err != nil {
		return TextMapping{}, err
	}
	defer func() { _ = f.Close() }()
	raw, err := os.ReadFile(f.Path())
	if err != nil {
		return TextMapping{}, err
	}
	q, err := quran()
	if err != nil {
		return TextMapping{}, err
	}
	if _, err := texts.ReadMapping(raw, q); err != nil {
		var no *texts.Refusal
		if errors.As(err, &no) {
			return TextMapping{}, unusable("mapping_unusable", no)
		}
		return TextMapping{}, err
	}
	name := mappingName(f.SHA256)
	return TextMapping{Mapping: name}, db.InTx(ctx, s.pool, func(tx db.Tx) error {
		if _, err := lockEditionFirst(ctx, tx, edition); err != nil {
			return err
		}
		return storeError(s.files.Put(ctx, storage.Private, TextFiles(edition)+name, f, storage.PutOptions{ContentType: "text/csv; charset=utf-8"}))
	})
}

func unusable(code string, no *texts.Refusal) error {
	e := &httperr.E{Status: http.StatusUnprocessableEntity, Code: code, Message: fmt.Sprintf("the file has %d problems", no.Count)}
	for _, p := range no.Problems[:min(20, len(no.Problems))] {
		e.Details = append(e.Details, httperr.FieldProblem{Location: fmt.Sprintf("line %d", p.Line), Message: p.Message})
	}
	return e
}

// lockEditionFirst locks the Source of an Edition, and refuses one that nothing is taken from.
func lockEditionFirst(ctx context.Context, tx db.Tx, id uuid.UUID) (sqlcdb.Edition, error) {
	e, err := tx.GetEdition(ctx, id)
	if e, err = held(e, err, errEditionNotFound); err != nil {
		return e, err
	}
	if err := openSource(ctx, tx, e.SourceID, errSourceNotFound); err != nil {
		return e, err
	}
	src, err := tx.GetSource(ctx, e.SourceID)
	if err != nil {
		return e, err
	}
	if src.State == refused || src.State == withdrawn {
		return e, stateConflict("a Source", src.State)
	}
	return e, nil
}

// lockText locks the Source of a text version and then its row.
func lockText(ctx context.Context, tx db.Tx, id uuid.UUID) (sqlcdb.TextVersion, error) {
	source, err := tx.GetSourceOfTextVersion(ctx, id)
	if source, err = held(source, err, errTextNotFound); err != nil {
		return sqlcdb.TextVersion{}, err
	}
	if err := openSource(ctx, tx, source, errTextNotFound); err != nil {
		return sqlcdb.TextVersion{}, err
	}
	row, err := tx.LockTextVersion(ctx, id)
	return held(row, err, errTextNotFound)
}

// textChange is what the audit log keeps. It outlives the purge of a Source, so nothing that
// stands in the file goes in, not even its version: only places, kinds and fingerprints.
func textChange(action string, id uuid.UUID, changes map[string]any) *change {
	return &change{action: action, subject: "text_version", id: id, changes: changes}
}

func moved(from, to string) map[string]any { return map[string]any{"from": from, "to": to} }

// moveText is a decision about a version as a whole.
func (s *Service) moveText(ctx context.Context, who audit.Actor, id uuid.UUID, action, to, reason string, from ...string) (TextVersionView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*change, error) {
		v, err := lockText(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		return decideText(ctx, tx, who, v, action, to, reason, from...)
	})
	if err != nil {
		return TextVersionView{}, err
	}
	return s.TextVersion(ctx, id)
}

func decideText(ctx context.Context, tx db.Tx, who audit.Actor, v sqlcdb.TextVersion, action, to, reason string, from ...string) (*change, error) {
	for _, state := range from {
		if v.State != state {
			continue
		}
		_, err := tx.DecideTextVersion(ctx, sqlcdb.DecideTextVersionParams{ID: v.ID, State: to, Reason: strings.TrimSpace(reason), DecidedBy: actorID(who)})
		if err != nil {
			return nil, err
		}
		changes := map[string]any{"state": moved(v.State, to)}
		if reason != "" {
			changes["reason"] = reason
		}
		return textChange(action, v.ID, changes), nil
	}
	return nil, stateConflict("a text", v.State)
}

// RefuseText ends what cannot be used, such as the text of another translator. The same file
// can be imported again after that, which begins with new questions.
func (s *Service) RefuseText(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) (TextVersionView, error) {
	return s.moveText(ctx, who, id, "text_version.refuse", refused, reason, importing, checking, building, draft, withdrawn)
}

// WithdrawText takes a published text from everybody at once.
func (s *Service) WithdrawText(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) (TextVersionView, error) {
	return s.moveText(ctx, who, id, "text_version.withdraw", withdrawn, reason, published)
}

// PublishText is allowed for a text that is complete and answered, whose fingerprints are all
// right at this moment, that a person has compared Surah by Surah (S81), and that we may show
// (ADM-4, contracts 1). It does not change which version a Surah is served with.
func (s *Service) PublishText(ctx context.Context, who audit.Actor, id uuid.UUID) (TextVersionView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*change, error) {
		v, err := lockText(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if v.State != draft && v.State != withdrawn {
			return nil, stateConflict("a text", v.State)
		}
		if err := mayPublishText(ctx, tx, id); err != nil {
			return nil, err
		}
		wrong, err := wrongInText(ctx, tx.Queries, v)
		if err != nil {
			return nil, err
		}
		if len(wrong) > 0 {
			return nil, &httperr.E{Status: http.StatusConflict, Code: "text_damaged", Message: "this text is not as it was imported: " + summary(wrong)}
		}
		if err := tx.MarkTextChecked(ctx, id); err != nil {
			return nil, err
		}
		return decideText(ctx, tx, who, v, "text_version.publish", published, "", draft, withdrawn)
	})
	if err != nil {
		return TextVersionView{}, err
	}
	return s.TextVersion(ctx, id)
}

func mayPublishText(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	has, err := tx.GetTextStanding(ctx, id)
	if err != nil {
		return err
	}
	// The text comes first: its Edition is published after it, and until then nobody is offered
	// either. In a demo installation the text of an Edition in the state demo needs no
	// permission yet (SRC-16 to SRC-19).
	inDemo := has.InDemo && has.EditionState == demo
	return missingFor([]need{
		{has.SourceApproved, "source.approval", "its Source is not approved"},
		{has.EditionState != disabled, "edition.state", "its Edition is disabled"},
		{has.TranslatorEnabled, "translator.enabled", "its Translator is disabled"},
		{has.TextDisplayCovered || inDemo, "permission.text_display", "no permission in force allows this text to be shown"},
		{has.Compared, "text.comparison", "not every Surah was compared with the publisher's own page or book"},
		{has.NumberingFits, "edition.numbering", "its Edition counts the Ayahs in another way than this text was imported with"},
	})
}

// OriginalOf is an address of the file as it was received.
func (s *Service) OriginalOf(ctx context.Context, id uuid.UUID) (DocumentAddress, error) {
	v, err := s.TextVersion(ctx, id)
	if err != nil {
		return DocumentAddress{}, err
	}
	row, err := s.q.GetTextVersion(ctx, id)
	if row, err = held(row, err, errTextNotFound); err != nil {
		return DocumentAddress{}, err
	}
	ends := time.Now().Add(documentFor)
	url, err := s.files.SignedURL(ctx, row.FileKey, documentFor, v.EditionSlug+"-"+row.FileSha256[:8]+path.Ext(row.FileKey))
	return DocumentAddress{URL: url, ExpiresAt: ends}, err
}

// SegmentView is what the translator wrote for one Ayah, or for several together.
type SegmentView struct {
	Surah    int16            `json:"surah"`
	AyahFrom int16            `json:"ayah_from"`
	AyahTo   int16            `json:"ayah_to"`
	Raw      string           `json:"raw" doc:"As received."`
	NotesRaw string           `json:"notes_raw" doc:"As received."`
	Runs     []texts.TextRun  `json:"runs"`
	Notes    []texts.TextNote `json:"notes"`
	Spoken   string           `json:"spoken" doc:"What a narrator reads."`
}

// SegmentList is the text of one Surah.
type SegmentList struct {
	Items []SegmentView `json:"items"`
	Made  bool          `json:"made" doc:"False while the findings are not answered: then only what was received is there, one item for each row of the file."`
}

// Segments are those of one Surah. Before they are made they are read from the file, so that
// whoever answers the findings can see the whole text.
func (s *Service) Segments(ctx context.Context, version uuid.UUID, surah int16) (SegmentList, error) {
	v, err := s.TextVersion(ctx, version)
	if err != nil {
		return SegmentList{}, err
	}
	if v.SegmentCount == 0 {
		return s.received(ctx, v, surah)
	}
	list, err := segmentsOf(ctx, s.q, version, &surah)
	if err != nil {
		return SegmentList{}, err
	}
	out := make([]SegmentView, len(list))
	for i, g := range list {
		out[i] = segmentView(g)
	}
	return SegmentList{Items: out, Made: true}, nil
}

func (s *Service) received(ctx context.Context, v TextVersionView, surah int16) (SegmentList, error) {
	if v.Format == "" { // it was not read, or could not be
		return SegmentList{}, stateConflict("a text", v.State)
	}
	row, err := s.q.GetTextVersion(ctx, v.ID)
	if row, err = held(row, err, errTextNotFound); err != nil {
		return SegmentList{}, err
	}
	_, rows, err := s.readText(ctx, row)
	if err != nil {
		return SegmentList{}, storeError(err)
	}
	out := SegmentList{Items: []SegmentView{}}
	for _, r := range rows {
		if r.Surah == surah {
			out.Items = append(out.Items, SegmentView{Surah: surah, AyahFrom: r.Ayah, AyahTo: r.To, Raw: r.Text, NotesRaw: r.Notes, Runs: []texts.TextRun{}, Notes: []texts.TextNote{}})
		}
	}
	return out, nil
}

func segmentView(g texts.Segment) SegmentView {
	return SegmentView{Surah: g.Surah, AyahFrom: g.From, AyahTo: g.To, Raw: g.Raw, NotesRaw: g.NotesRaw, Runs: g.Runs, Notes: g.Notes, Spoken: g.Spoken}
}

func segmentsOf(ctx context.Context, q *sqlcdb.Queries, version uuid.UUID, surah *int16) ([]texts.Segment, error) {
	rows, err := q.ListSegments(ctx, sqlcdb.ListSegmentsParams{TextVersionID: version, SurahID: surah})
	if err != nil {
		return nil, fmt.Errorf("catalog: segments: %w", err)
	}
	out := make([]texts.Segment, len(rows))
	for i, r := range rows {
		g := texts.Segment{
			Surah: r.SurahID, From: r.AyahFrom, To: r.AyahTo, Raw: r.Raw, NotesRaw: r.NotesRaw, Spoken: r.Spoken,
			RawSHA: r.RawSha256, SpokenSHA: r.SpokenSha256, SpokenWithoutAdded: r.SpokenWithoutAddedSha256,
		}
		if err := errors.Join(json.Unmarshal(r.Runs, &g.Runs), json.Unmarshal(r.Notes, &g.Notes)); err != nil {
			return nil, &damaged{fmt.Sprintf("%d:%d cannot be read: %v", r.SurahID, r.AyahFrom, err)}
		}
		out[i] = g
	}
	return out, nil
}
