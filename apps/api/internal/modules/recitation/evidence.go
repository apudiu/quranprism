package recitation

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
)

// Nobody may assume which text was read (S32, contracts 4). Whoever uploads says it, and how
// we know. The server works out the fingerprint of what this Reciter reads there, and takes
// none from outside.

// How we know which text was read.
const (
	publisherStatement = "publisher_statement"
	ownRecording       = "own_recording"
	byListening        = "listening"
	sameWords          = "same_words"
)

// TextRead is what every upload of a translation has to say. Nothing here has a default.
type TextRead struct {
	ReadFrom     param.ID `query:"read_from" format:"uuid" doc:"The text version that was read. Needed for a translation; Arabic has one text."`
	Evidence     string   `query:"evidence" enum:"publisher_statement,own_recording,listening,same_words" doc:"How we know that. same_words: nobody says which version it was, but the words of this Surah are the same in the one that was in force on the day of the recording and in every later one."`
	EvidenceNote string   `query:"evidence_note" maxLength:"2000" doc:"Which letter or page says so, who compared by listening, or where the day of the recording is written."`
	RecordedOn   string   `query:"recorded_on" format:"date" doc:"For same_words only: the day of the recording. If nobody knows it, the Surah cannot be taken."`
	Versions     []string `query:"versions,explode" maxItems:"50" doc:"For same_words only: every version that the publisher has released, from the one in force before that day to the newest, as the publisher calls them. Copy them from there and not from here: this is how a missing one is found."`
}

// whatWasRead is the checked answer: the text, how we know, and the passages of the Surah with
// the fingerprints of what this Reciter reads there.
type whatWasRead struct {
	version        pgtype.UUID
	evidence, note string
	recordedOn     pgtype.Date
	passages       []sqlcdb.ListPassagesRow
}

func (w whatWasRead) find(from, to int16) (sqlcdb.ListPassagesRow, error) {
	for _, p := range w.passages {
		if p.AyahFrom != from || p.AyahTo != to {
			continue
		}
		if !p.IsRead {
			return p, errNothingRead
		}
		return p, nil
	}
	return sqlcdb.ListPassagesRow{}, errNoPassage
}

// readBy is asked twice: before a file is received, and again under the lock of the Reciter.
func readBy(ctx context.Context, q *sqlcdb.Queries, r sqlcdb.Reciter, surah int16, said TextRead) (whatWasRead, error) {
	var out whatWasRead
	id := said.ReadFrom.Ptr()
	if isArabic(r) {
		if id != nil || said.Evidence != "" || said.EvidenceNote != "" || said.RecordedOn != "" || len(said.Versions) > 0 {
			return out, errOneArabicText
		}
		return out, passagesInto(ctx, q, r, surah, &out)
	}
	out.version, out.evidence = staff.OrNull(id), said.Evidence
	staff.Put(&out.note, &said.EvidenceNote)
	switch {
	case id == nil:
		return out, errTextNotSaid
	case out.evidence == "":
		return out, errEvidenceNotSaid
	case out.note == "":
		return out, errNoteNeeded
	case out.evidence == ownRecording && !r.Commissioned:
		return out, errNotOurs
	case out.evidence != sameWords && (said.RecordedOn != "" || len(said.Versions) > 0):
		return out, httperr.Invalid("recorded_on", "the day and the versions are only for the evidence same_words")
	}
	if err := passagesInto(ctx, q, r, surah, &out); err != nil {
		return out, err
	}
	if out.evidence == sameWords {
		if said.RecordedOn == "" {
			return out, errDayUnknown
		}
		day, err := pastDay("recorded_on", said.RecordedOn, 1900)
		if err != nil {
			return out, err
		}
		out.recordedOn = day
		texts, err := q.ListTextsForRecording(ctx, sqlcdb.ListTextsForRecordingParams{ReciterID: r.ID, SurahID: surah})
		if err != nil {
			return out, fmt.Errorf("recitation: versions of a text: %w", err)
		}
		if err := sameSince(texts, day.Time, said.Versions, *id); err != nil {
			return out, err
		}
	}
	return out, catalog.SurahIsSound(ctx, q, *id, surah)
}

func passagesInto(ctx context.Context, q *sqlcdb.Queries, r sqlcdb.Reciter, surah int16, out *whatWasRead) (err error) {
	out.passages, err = q.ListPassages(ctx, sqlcdb.ListPassagesParams{ReciterID: r.ID, TextVersionID: out.version, SurahID: surah})
	if err != nil {
		return fmt.Errorf("recitation: passages: %w", err)
	}
	if len(out.passages) == 0 {
		return errNoSuchText
	}
	return nil
}

// A day begins 14 hours before midnight in UTC somewhere on the Earth, and ends somewhere else
// 12 hours after the next one. Of a release we know the day and no more.
const (
	dayBegins = 14 * time.Hour
	dayIsOver = 36 * time.Hour
)

// sameSince refuses unless the words of the Surah are the same in every version that may have
// been in force on the day of the recording, and in every later one, and unless we can compare
// all of those that the publisher has. texts come in the order in which they were released;
// those of one day have no order, and all of them count.
func sameSince(texts []sqlcdb.ListTextsForRecordingRow, day time.Time, named []string, readFrom uuid.UUID) error {
	releasedOn := func(t sqlcdb.ListTextsForRecordingRow) time.Time {
		return t.ReleasedAt.Time.UTC().Truncate(24 * time.Hour)
	}
	names := make([]string, len(named))
	for i, n := range named {
		names[i] = strings.TrimSpace(n)
	}
	first := -1 // the one in force when the day began, or one of several
	for i, t := range texts {
		if t.ReleasedAt.Valid && !releasedOn(t).Add(dayIsOver).After(day.Add(-dayBegins)) && (first < 0 || !releasedOn(t).Equal(releasedOn(texts[first]))) {
			first = i
		}
	}
	if first < 0 {
		return missingVersion("the one that was in force before %s, the day of the recording", day.Format(time.DateOnly))
	}
	// Whoever names an older one says that it counts, too.
	for i, t := range texts[:first] {
		if slices.Contains(names, t.Version) {
			first = i
			break
		}
	}
	for first > 0 && releasedOn(texts[first-1]).Equal(releasedOn(texts[first])) {
		first--
	}
	since := texts[first:]
	for _, t := range since {
		switch {
		case t.IsRefused:
			return missingVersion("%q, which was refused here, so nobody can compare it", cut(t.Version))
		case !t.HasPassed && t.Version == "":
			return missingVersion("one whose import has just begun")
		case !t.HasPassed:
			return missingVersion("%q, whose import is not finished", cut(t.Version))
		}
	}
	for _, n := range names {
		if !slices.ContainsFunc(since, func(t sqlcdb.ListTextsForRecordingRow) bool { return t.Version == n }) {
			return missingVersion("%q", cut(n))
		}
	}
	for _, t := range since {
		if !slices.Contains(names, t.Version) {
			return httperr.InvalidAs("text_version_not_named", "versions", fmt.Sprintf(
				"we have the version %q, which may have been in force on %s or came later, and is not among those you name: look again at what the publisher has released", cut(t.Version), day.Format(time.DateOnly)))
		}
	}
	for _, t := range since[1:] {
		if t.WordsSha256 != since[0].WordsSha256 {
			return httperr.InvalidAs("words_changed", "evidence", fmt.Sprintf(
				"the words of this Surah in the version %q are others than in %q, so somebody has to find out which was read", cut(t.Version), cut(since[0].Version)))
		}
	}
	if !slices.ContainsFunc(since, func(t sqlcdb.ListTextsForRecordingRow) bool {
		return t.ID == readFrom && t.ReleasedAt.Valid && !releasedOn(t).After(day)
	}) {
		return httperr.Invalid("read_from", fmt.Sprintf("this version was not in force on that day, and %q was", cut(since[0].Version)))
	}
	return nil
}

func missingVersion(format string, a ...any) error {
	return httperr.InvalidAs("text_version_missing", "versions", "a version of the text is missing here: "+fmt.Sprintf(format, a...)+". Import it first, or ask the publisher which text was read")
}

// pastDay is one that has been, and not in a year that can only be a slip.
func pastDay(field, s string, firstYear int) (pgtype.Date, error) {
	day, err := staff.PastDay(field, s)
	if err == nil && day.Time.Year() < firstYear {
		err = httperr.Invalid(field, fmt.Sprintf("this is before %d: look at the year", firstYear))
	}
	return day, err
}

// cut shortens what somebody else wrote before we repeat it.
func cut(s string) string {
	const most = 60
	if r := []rune(s); len(r) > most {
		return string(r[:most]) + "…"
	}
	return s
}

// lockForUpload is lockReciter for whoever brings a file.
func lockForUpload(ctx context.Context, tx db.Tx, id uuid.UUID) (sqlcdb.Reciter, error) {
	r, err := lockReciter(ctx, tx, id, catalog.SourcesToTakeFrom)
	if err != nil {
		return r, err
	}
	return r, takesFiles(r)
}

func takesFiles(r sqlcdb.Reciter) error {
	switch {
	case r.Kind != hosted:
		return errStreamed
	case r.State == disabled:
		return staff.StateConflict("a Reciter", r.State)
	}
	return nil
}
