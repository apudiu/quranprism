package recitation

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// Whether something may be heard is decided in SQL and nowhere else (offer_of_reciter and
// offer_of_surah). Here it is asked before anything is published, and explained to staff.

// withdrawn is a Surah that was published. It comes back only through the same checks.
const withdrawn = "withdrawn"

// obstacle is what can stand between a Surah and the listeners. The names come from SQL.
type obstacle struct {
	what, says string
	code       string // of the whole refusal, when this is the first thing that is missing
}

const (
	permissionMissing  = "permission_missing"
	coverageIncomplete = "coverage_incomplete"
	voiceNotConfirmed  = "voice_not_confirmed"
	textMissing        = "text_missing"
	checkMissing       = "audio_check_missing"
	notPublished       = "not_published"
)

const (
	noCoverage       = "audio.coverage"
	surahUnpublished = "surah.published"
	reciterNotOut    = "reciter.published"
	noSurah          = "reciter.surah"
)

// obstacles are in the order in which somebody gets them out of the way.
var obstacles = []obstacle{
	{"source.approval", "the Source of this Reciter is not approved", permissionMissing},
	{"edition.source", "the Source of the Edition is not approved", permissionMissing},
	{"permission.text_display", "no permission in force allows the text to be shown", permissionMissing},
	{"permission.recording", "no permission in force allows this text to be recorded", permissionMissing},
	{"permission.audio_hosting", "no permission in force allows the files to be played from here", permissionMissing},
	{"permission.storage", "no permission in force allows the files to be stored here", permissionMissing},
	{"permission.audio_streaming", "no permission in force allows the files to be played from the Source", permissionMissing},
	{"voice.confirmation", "nobody has confirmed that this voice is human", voiceNotConfirmed},
	{"translator.enabled", "the Translator is disabled", permissionMissing},
	{"text.published", "the text that was read is not published", textMissing},
	{"text.latest", "the permission holds only for the newest text, and that one has other words here", permissionMissing},
	{"edition.published", "the Edition is not published", notPublished},
	{noCoverage, "not every Ayah has its file", coverageIncomplete},
	{"audio.findings", "something was found in the files that nobody has listened to and cleared", checkMissing},
	{"audio.listening", "nobody has listened to exactly these files from the first to the last", checkMissing},
	{"audio.check", "the audio check of these files is not completed", checkMissing},
	{noSurah, "no Surah of it is published and lacks nothing", coverageIncomplete},
	{surahUnpublished, "this Surah is not published", notPublished},
	{reciterNotOut, "the Reciter is not published", notPublished},
}

func obstacleOf(what string) (at int, o obstacle) {
	if at = slices.IndexFunc(obstacles, func(o obstacle) bool { return o.what == what }); at < 0 {
		return len(obstacles), obstacle{what, what, notPublished} // of a newer database
	}
	return at, obstacles[at]
}

// inOrder puts what is missing into the order of obstacles, each once.
func inOrder(missing []string) []string {
	out := slices.Clone(missing)
	slices.SortStableFunc(out, func(a, b string) int {
		x, _ := obstacleOf(a)
		y, _ := obstacleOf(b)
		return x - y
	})
	return slices.Compact(out)
}

// refusal names all that is missing at once (REC-8). says is for what can be said more exactly.
func refusal(missing []string, says map[string]string) error {
	if len(missing) == 0 {
		return nil
	}
	missing = inOrder(missing)
	_, first := obstacleOf(missing[0])
	e := &httperr.E{Status: http.StatusUnprocessableEntity, Code: first.code, Message: "this cannot be published yet"}
	for _, what := range missing {
		_, o := obstacleOf(what)
		if better := says[what]; better != "" {
			o.says = better
		}
		e.Details = append(e.Details, httperr.FieldProblem{Location: o.what, Message: o.says})
	}
	return e
}

// PublishSurahRequest names one Surah of a Reciter.
type PublishSurahRequest struct {
	Surah         int16      `json:"surah" minimum:"1" maximum:"114"`
	TextVersionID *uuid.UUID `json:"text_version_id,omitempty" format:"uuid" doc:"The text that was read, and is served with it. None for Arabic."`
}

// WithdrawSurahRequest takes one Surah of a Reciter from everybody.
type WithdrawSurahRequest struct {
	Surah  int16  `json:"surah" minimum:"1" maximum:"114"`
	Reason string `json:"reason" minLength:"1" maxLength:"2000"`
}

// Obstacle is one thing that stands between a Surah and the listeners.
type Obstacle struct {
	What string `json:"what" example:"permission.audio_hosting" doc:"Leads to the place where it is put right."`
	Says string `json:"says"`
}

// SurahOffer says how far a Surah is on its way to the listeners.
type SurahOffer struct {
	Surah         int16       `json:"surah"`
	State         string      `json:"state" enum:"draft,published,withdrawn"`
	IsOffered     bool        `json:"is_offered" doc:"Listeners get it at this moment, except where the Reciter is blocked."`
	TextVersionID *uuid.UUID  `json:"text_version_id" format:"uuid" doc:"What is asked about: the text that was named, else the one that is served, else the newest. Null for Arabic."`
	FilesSHA256   *string     `json:"files_sha256" doc:"Of all current files together. Null while one is missing."`
	Bismillah     *string     `json:"bismillah" enum:"separate,inside_first_ayah" doc:"Where the audio check of these files found it (REC-18). Null for Surah 1 and 9, and without a check."`
	IsChecked     bool        `json:"is_checked" doc:"The audio check of exactly these files is completed."`
	OpenFindings  int32       `json:"open_findings" doc:"What a machine found in the files and nobody has cleared."`
	Missing       []Obstacle  `json:"missing" doc:"All that stands between it and the listeners, in the order in which it is put right."`
	WithoutFile   []AyahRange `json:"without_file" doc:"The Ayahs without a file, when one Surah is asked about."`
	NeverRead     []AyahRange `json:"never_read" doc:"Those of them where the translator wrote only added words, which this Reciter does not read: with them the Surah is never published (S88)."`
	Reason        string      `json:"reason" doc:"Why it was withdrawn."`
	DecidedAt     *time.Time  `json:"decided_at" doc:"When it was published or withdrawn last."`
	DecidedByName *string     `json:"decided_by_name" doc:"Null when the program did it."`
}

// ReciterOffers is what listeners get of a Reciter, and why not the rest.
type ReciterOffers struct {
	State     string       `json:"state" enum:"draft,demo,published,disabled"`
	Offered   int          `json:"offered" doc:"How many Surahs listeners get at this moment."`
	BlockedIn []string     `json:"blocked_in" doc:"The countries where nothing of it is played, by a block or since no permission reaches there (SRC-8)."`
	Items     []SurahOffer `json:"items" doc:"All 114."`
}

func surahOffer(reciterState string, row sqlcdb.ListSurahStandingsRow) SurahOffer {
	missing := row.Missing
	if row.State != published {
		missing = append(missing, surahUnpublished)
	}
	if reciterState != published && reciterState != demo {
		missing = append(missing, reciterNotOut)
	}
	out := SurahOffer{
		Surah: row.SurahID, State: row.State, IsOffered: row.IsOffered, TextVersionID: staff.IDOrNil(row.TextVersionID), FilesSHA256: staff.TextOrNil(row.FilesSha256),
		Bismillah: row.Bismillah, IsChecked: row.AudioCheckID.Valid, OpenFindings: row.OpenFindings, Missing: []Obstacle{}, WithoutFile: []AyahRange{}, NeverRead: []AyahRange{},
		Reason: row.Reason, DecidedAt: staff.TimeOrNil(row.DecidedAt), DecidedByName: row.DecidedByName,
	}
	for _, what := range inOrder(missing) {
		_, o := obstacleOf(what)
		out.Missing = append(out.Missing, Obstacle{What: o.what, Says: o.says})
	}
	return out
}

// Offers says of all 114 what stands between them and the listeners.
func (s *Service) Offers(ctx context.Context, reciter uuid.UUID, choice TextChoice) (ReciterOffers, error) {
	version := staff.OrNull(choice.TextVersionID.Ptr())
	r, err := s.reciterForText(ctx, reciter, version)
	if err != nil {
		return ReciterOffers{}, err
	}
	rows, err := s.q.ListSurahStandings(ctx, sqlcdb.ListSurahStandingsParams{ReciterID: reciter, TextVersionID: version})
	if err != nil {
		return ReciterOffers{}, fmt.Errorf("recitation: offers: %w", err)
	}
	out := ReciterOffers{State: r.State, Items: make([]SurahOffer, len(rows))}
	for i, row := range rows {
		if out.Items[i] = surahOffer(r.State, row); row.IsOffered {
			out.Offered++
		}
	}
	out.BlockedIn, err = s.q.ListBlockedCountries(ctx, reciter)
	return out, err
}

// reciterForText refuses a text that is none of this Reciter.
func (s *Service) reciterForText(ctx context.Context, reciter uuid.UUID, version pgtype.UUID) (sqlcdb.Reciter, error) {
	r, err := s.q.GetReciter(ctx, reciter)
	if r, err = staff.Held(r, err, errReciterNotFound); err != nil {
		return r, err
	}
	return r, ownText(ctx, s.q, r, version)
}

func ownText(ctx context.Context, q *sqlcdb.Queries, r sqlcdb.Reciter, version pgtype.UUID) error {
	if !version.Valid {
		return nil
	}
	if isArabic(r) {
		return errOneArabicText
	}
	v, err := q.GetTextVersion(ctx, version.Bytes)
	if db.IsNoRows(err) || err == nil && v.EditionID != uuid.UUID(r.EditionID.Bytes) {
		return errNoSuchText
	}
	return err
}

// Offer says it of one Surah, with the Ayahs that have no file.
func (s *Service) Offer(ctx context.Context, in *ReciterSurahInput) (SurahOffer, error) {
	return s.offerOf(ctx, in.ID, in.Surah, staff.OrNull(in.TextVersionID.Ptr()))
}

func (s *Service) offerOf(ctx context.Context, reciter uuid.UUID, surah int16, version pgtype.UUID) (SurahOffer, error) {
	r, err := s.reciterForText(ctx, reciter, version)
	if err != nil {
		return SurahOffer{}, err
	}
	row, err := standingOf(ctx, s.q, reciter, surah, version)
	if err != nil {
		return SurahOffer{}, err
	}
	out := surahOffer(r.State, row)
	out.WithoutFile, out.NeverRead, err = holes(ctx, s.q, reciter, surah, row.TextVersionID)
	return out, err
}

func standingOf(ctx context.Context, q *sqlcdb.Queries, reciter uuid.UUID, surah int16, version pgtype.UUID) (sqlcdb.ListSurahStandingsRow, error) {
	rows, err := q.ListSurahStandings(ctx, sqlcdb.ListSurahStandingsParams{ReciterID: reciter, TextVersionID: version, SurahID: &surah})
	return staff.Found(rows, err, errReciterNotFound)
}

func holes(ctx context.Context, q *sqlcdb.Queries, reciter uuid.UUID, surah int16, version pgtype.UUID) (without, never []AyahRange, err error) {
	rows, err := q.ListPassagesWithoutFile(ctx, sqlcdb.ListPassagesWithoutFileParams{ReciterID: reciter, TextVersionID: version, SurahID: surah})
	without, never = []AyahRange{}, []AyahRange{}
	for _, p := range rows {
		without = append(without, AyahRange{p.AyahFrom, p.AyahTo})
		if !p.IsRead {
			never = append(never, AyahRange{p.AyahFrom, p.AyahTo})
		}
	}
	return without, never, err
}

// coverageSays names the Ayahs, and says it when no file can ever help (S88).
func coverageSays(without, never []AyahRange) string {
	says := "no file for " + ranges(without)
	if len(never) > 0 {
		says += ". In " + ranges(never) + " the translator wrote only added words, which this Reciter does not read: this Surah cannot be published for them"
	}
	return says
}

func ranges(of []AyahRange) string {
	const most = 20
	names := make([]string, 0, most+1)
	for i, r := range of {
		if i == most {
			names = append(names, fmt.Sprintf("and %d more", len(of)-most))
			break
		}
		names = append(names, rangeOf(r.From, r.To))
	}
	return strings.Join(names, ", ")
}

// PublishSurah offers one Surah, with the text that was read. Its Reciter is published after
// the first of them, and until then nobody hears it.
func (s *Service) PublishSurah(ctx context.Context, who audit.Actor, reciter uuid.UUID, req PublishSurahRequest) (SurahOffer, error) {
	version := staff.OrNull(req.TextVersionID)
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		r, err := lockReciter(ctx, tx, reciter, catalog.OpenSources)
		if err != nil {
			return nil, err
		}
		if r.State == disabled {
			return nil, staff.StateConflict("a Reciter", r.State)
		}
		if !isArabic(r) && !version.Valid {
			return nil, errTextNotSaid
		}
		if err := ownText(ctx, tx.Queries, r, version); err != nil {
			return nil, err
		}
		before, err := tx.GetReciterSurah(ctx, sqlcdb.GetReciterSurahParams{ReciterID: reciter, SurahID: req.Surah})
		if err != nil && !db.IsNoRows(err) {
			return nil, err
		}
		if before.State == published {
			return nil, staff.StateConflict("a Surah", before.State)
		}
		has, err := standingOf(ctx, tx.Queries, reciter, req.Surah, version)
		if err != nil {
			return nil, err
		}
		if len(has.Missing) > 0 {
			says := map[string]string{}
			if slices.Contains(has.Missing, noCoverage) {
				without, never, err := holes(ctx, tx.Queries, reciter, req.Surah, version)
				if err != nil {
					return nil, err
				}
				says[noCoverage] = coverageSays(without, never)
			}
			return nil, refusal(has.Missing, says)
		}
		if err := tx.FixReading(ctx, reciter); err != nil {
			return nil, err
		}
		after, err := tx.PublishReciterSurah(ctx, sqlcdb.PublishReciterSurahParams{AudioCheckID: has.AudioCheckID.Bytes, DecidedBy: staff.ActorID(who)})
		if err != nil {
			return nil, err
		}
		return surahChange("reciter.publish_surah", before, after)
	})
	if err != nil {
		return SurahOffer{}, err
	}
	return s.offerOf(ctx, reciter, req.Surah, version)
}

// surahChange names the Surah in the audit log, whose subject is the Reciter.
func surahChange(action string, before, after sqlcdb.ReciterSurah) (*staff.Change, error) {
	c, err := staff.Changed(action, "reciter", after.ReciterID, before, after)
	if err != nil || c == nil {
		return c, err
	}
	delete(c.Changes, "reciter_id")
	delete(c.Changes, "decided_by") // the row of the log says who, and when
	delete(c.Changes, "decided_at")
	c.Changes["surah"] = after.SurahID
	delete(c.Changes, "surah_id")
	return c, nil
}

// WithdrawSurah takes one Surah from everybody at once.
func (s *Service) WithdrawSurah(ctx context.Context, who audit.Actor, reciter uuid.UUID, req WithdrawSurahRequest) (SurahOffer, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		if _, err := lockReciter(ctx, tx, reciter, catalog.OpenSources); err != nil {
			return nil, err
		}
		before, err := tx.GetReciterSurah(ctx, sqlcdb.GetReciterSurahParams{ReciterID: reciter, SurahID: req.Surah})
		if db.IsNoRows(err) {
			return nil, staff.StateConflict("a Surah", draft)
		}
		if err != nil {
			return nil, err
		}
		if before.State != published {
			return nil, staff.StateConflict("a Surah", before.State)
		}
		after, err := tx.WithdrawReciterSurah(ctx, sqlcdb.WithdrawReciterSurahParams{
			ReciterID: reciter, SurahID: req.Surah, Reason: strings.TrimSpace(req.Reason), DecidedBy: staff.ActorID(who),
		})
		if err != nil {
			return nil, err
		}
		return surahChange("reciter.withdraw_surah", before, after)
	})
	if err != nil {
		return SurahOffer{}, err
	}
	return s.offerOf(ctx, reciter, req.Surah, pgtype.UUID{})
}

// withdrawFallen takes back what no longer rests on what was checked, after a change of files
// or checks, in the transaction of that change. It returns the Surahs, for the audit log.
func withdrawFallen(ctx context.Context, tx db.Tx, reciter uuid.UUID, surah *int16, why string) ([]int16, error) {
	fell, err := tx.WithdrawWhatFell(ctx, sqlcdb.WithdrawWhatFellParams{ReciterID: reciter, SurahID: surah, Reason: why})
	if err != nil {
		return nil, fmt.Errorf("recitation: withdraw what fell: %w", err)
	}
	slices.Sort(fell)
	return fell, nil
}

// PublishReciter offers what is published of its Surahs. It names everything that is missing
// for that at once (REC-8, ADM-7).
func (s *Service) PublishReciter(ctx context.Context, who audit.Actor, id uuid.UUID) (ReciterView, error) {
	return s.changeReciter(ctx, who, id, "reciter.publish", func(tx db.Tx, r *sqlcdb.Reciter) (map[string]any, error) {
		if r.State != draft && r.State != demo {
			return nil, staff.StateConflict("a Reciter", r.State)
		}
		has, err := tx.MissingForReciter(ctx, id)
		if err != nil {
			return nil, err
		}
		if !has.HasSurah {
			has.Missing = append(has.Missing, noSurah)
		}
		r.State = published
		return nil, refusal(has.Missing, nil)
	})
}

// DemoReciter shows it in a demo installation, and nowhere else (SRC-16).
func (s *Service) DemoReciter(ctx context.Context, who audit.Actor, id uuid.UUID) (ReciterView, error) {
	return s.moveReciter(ctx, who, id, "reciter.demo", demo, draft)
}

// WithdrawReciter takes all of a Reciter from everybody at once. It is a draft again, and is
// published anew through the same checks.
func (s *Service) WithdrawReciter(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) (ReciterView, error) {
	return s.changeReciter(ctx, who, id, "reciter.withdraw", func(_ db.Tx, r *sqlcdb.Reciter) (map[string]any, error) {
		if r.State != published && r.State != demo {
			return nil, staff.StateConflict("a Reciter", r.State)
		}
		r.State = draft
		return map[string]any{"reason": strings.TrimSpace(reason)}, nil
	})
}
