package recitation

import (
	"context"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// The audio check (ADM-20, S64): a machine finds what is unusual, a person opens each of these
// files and says why it may stay, somebody listens to the whole Surah, and then the check is
// completed for exactly these files.

const cover = "cover"

// AudioFindingView is what a machine found in one file.
type AudioFindingView struct {
	Surah         int16       `json:"surah"`
	AyahFrom      int16       `json:"ayah_from" doc:"0 for the Bismillah."`
	AyahTo        int16       `json:"ayah_to"`
	FileID        uuid.UUID   `json:"file_id" format:"uuid"`
	Finding       string      `json:"finding" enum:"cover,tags,trailing_bytes,silence_unclear,silence,clipping,cut_off,quiet,length,same_bytes" doc:"length: far longer or shorter than this Reciter needs for so many letters. silence: more than 3 s at an end or 5 s inside. quiet: below -20 LUFS."`
	SameBytesAs   []SamePlace `json:"same_bytes_as" doc:"Where else the very same file is, in any Reciter."`
	DurationMS    int32       `json:"duration_ms"`
	ExpectedMS    *int32      `json:"expected_ms" doc:"For length: what this Reciter would need. Null while there are fewer than five files."`
	IsCleared     bool        `json:"is_cleared"`
	Reason        string      `json:"reason"`
	ClearedAt     *time.Time  `json:"cleared_at"`
	ClearedByName *string     `json:"cleared_by_name"`
}

// SamePlace is a place of any Reciter.
type SamePlace struct {
	ReciterID uuid.UUID `json:"reciter_id" format:"uuid"`
	Surah     int16     `json:"surah"`
	AyahFrom  int16     `json:"ayah_from"`
	AyahTo    int16     `json:"ayah_to"`
}

func samePlaces(about []string) []SamePlace {
	out := []SamePlace{}
	for _, a := range about {
		var p SamePlace
		parts := strings.Fields(a) // the function audio_findings writes them, and a test reads them
		if len(parts) != 4 {
			continue
		}
		p.ReciterID, _ = uuid.Parse(parts[0])
		for i, to := range []*int16{&p.Surah, &p.AyahFrom, &p.AyahTo} {
			n, _ := strconv.ParseInt(parts[i+1], 10, 16)
			*to = int16(n)
		}
		out = append(out, p)
	}
	return out
}

func audioFindingView(row sqlcdb.ListAudioFindingsRow) AudioFindingView {
	out := AudioFindingView{
		Surah: row.SurahID, AyahFrom: row.AyahFrom, AyahTo: row.AyahTo, FileID: row.FileID, Finding: row.Finding, SameBytesAs: samePlaces(row.About),
		DurationMS: row.DurationMs, IsCleared: row.IsCleared, Reason: row.Reason, ClearedAt: staff.TimeOrNil(row.ClearedAt), ClearedByName: row.ClearedByName,
	}
	if row.ExpectedMs > 0 {
		out.ExpectedMS = &row.ExpectedMs
	}
	return out
}

// AudioFindingFilter says of what.
type AudioFindingFilter struct {
	Surah int16 `query:"surah" minimum:"0" maximum:"114" doc:"0 for all."`
	TextChoice
}

// AudioFindings are those of a Reciter for one text, the open ones first.
type AudioFindings struct {
	TextVersionID *uuid.UUID         `json:"text_version_id" format:"uuid" doc:"What is asked about: the newest unless another one was named. Null for Arabic."`
	Items         []AudioFindingView `json:"items"`
}

// AudioFindings lists what was found in the files of a Reciter.
func (s *Service) AudioFindings(ctx context.Context, reciter uuid.UUID, f AudioFindingFilter) (AudioFindings, error) {
	r, err := s.reciterForText(ctx, reciter, staff.OrNull(f.TextVersionID.Ptr()))
	if err != nil {
		return AudioFindings{}, err
	}
	version, none, err := s.textToLookAt(ctx, r, f.TextChoice)
	out := AudioFindings{TextVersionID: staff.IDOrNil(version), Items: []AudioFindingView{}}
	if err != nil || none {
		return out, err
	}
	rows, err := s.q.ListAudioFindings(ctx, sqlcdb.ListAudioFindingsParams{ReciterID: reciter, TextVersionID: version, SurahID: surahOrNil(f.Surah)})
	for _, row := range rows {
		out.Items = append(out.Items, audioFindingView(row))
	}
	return out, err
}

// ClearFindingRequest says why a finding may stay.
type ClearFindingRequest struct {
	Finding     string      `json:"finding" enum:"cover,tags,trailing_bytes,silence_unclear,silence,clipping,cut_off,quiet,length,same_bytes"`
	SameBytesAs []SamePlace `json:"same_bytes_as,omitempty" maxItems:"10000" doc:"For same_bytes: the places as they were shown. If there are others by now, it is refused."`
	Reason      string      `json:"reason" minLength:"1" maxLength:"2000" example:"The two Ayahs have the same words."`
}

var (
	errNoFinding      = httperr.New(http.StatusConflict, "no_such_finding", "nothing of this kind is found in this file now")
	errFindingChanged = httperr.New(http.StatusConflict, "finding_changed", "the same file is in other places than you were shown: look again")
	errNotOpened      = httperr.New(http.StatusConflict, "not_opened", "open this file first: nothing is cleared that nobody listened to or looked at")
	errNotCurrent     = httperr.New(http.StatusConflict, "file_replaced", "another file has taken the place of this one")
	errBismillah      = httperr.InvalidAs("bismillah_missing", "bismillah", "say whether the Bismillah is a part of the first file: every Surah needs the answer but 1 and 9, which have none")
	errOpenFindings   = httperr.New(http.StatusConflict, "findings_open", "something was found in the files that nobody has cleared")
	errNotListened    = httperr.New(http.StatusConflict, "not_listened", "nobody has listened to exactly these files: write that down first")
)

// ClearFinding is for one finding of one file, by somebody who has opened it.
func (s *Service) ClearFinding(ctx context.Context, who audit.Actor, file uuid.UUID, req ClearFindingRequest) (AudioFindingView, error) {
	var out AudioFindingView
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		f, err := tx.GetAudioFile(ctx, file)
		if f, err = staff.Held(f, err, errFileNotFound); err != nil {
			return nil, err
		}
		if _, err := lockReciter(ctx, tx, f.ReciterID, catalog.OpenSources); err != nil {
			return nil, err
		}
		if f, err = tx.GetAudioFile(ctx, file); err != nil {
			return nil, err
		}
		if !f.IsCurrent {
			return nil, errNotCurrent
		}
		found, err := findingOf(ctx, tx.Queries, f, req.Finding)
		if err != nil {
			return nil, err
		}
		if len(req.SameBytesAs) != len(found.About) || slices.ContainsFunc(samePlaces(found.About), func(p SamePlace) bool { return !slices.Contains(req.SameBytesAs, p) }) {
			return nil, errFindingChanged
		}
		what := "sound"
		if req.Finding == cover && f.Kind == hosted {
			what = cover
		}
		if who.UserID == nil {
			return nil, errNotOpened
		}
		if has, err := tx.HasOpenedAudio(ctx, sqlcdb.HasOpenedAudioParams{FileID: file, UserID: *who.UserID, What: what}); err != nil {
			return nil, err
		} else if !has {
			return nil, errNotOpened
		}
		row, err := tx.ClearAudioFinding(ctx, sqlcdb.ClearAudioFindingParams{
			FileID: file, Finding: req.Finding, About: found.About, Reason: strings.TrimSpace(req.Reason), CreatedBy: staff.ActorID(who),
		})
		if err != nil {
			return nil, err
		}
		if found, err = findingOf(ctx, tx.Queries, f, req.Finding); err != nil {
			return nil, err
		}
		out = audioFindingView(found)
		c, err := staff.Changed("audio_file.clear", "audio_file", file, nil, row)
		if err != nil {
			return nil, err
		}
		delete(c.Changes, "reason") // may quote the text, and the log outlives a purge
		return c, nil
	})
	return out, err
}

func findingOf(ctx context.Context, q *sqlcdb.Queries, f sqlcdb.AudioFile, finding string) (sqlcdb.ListAudioFindingsRow, error) {
	rows, err := q.ListAudioFindings(ctx, sqlcdb.ListAudioFindingsParams{ReciterID: f.ReciterID, TextVersionID: f.TextVersionID, SurahID: &f.SurahID})
	if err != nil {
		return sqlcdb.ListAudioFindingsRow{}, err
	}
	at := slices.IndexFunc(rows, func(r sqlcdb.ListAudioFindingsRow) bool { return r.FileID == f.ID && r.Finding == finding })
	if at < 0 {
		return sqlcdb.ListAudioFindingsRow{}, errNoFinding
	}
	return rows[at], nil
}

// opened writes down that somebody of staff got the address or the picture of a file.
func (s *Service) opened(ctx context.Context, who audit.Actor, file uuid.UUID, what string) error {
	if who.UserID == nil {
		return nil
	}
	return s.q.OpenAudio(ctx, sqlcdb.OpenAudioParams{FileID: file, UserID: *who.UserID, What: what})
}

// CompleteAudioCheckRequest completes the audio check of one Surah.
type CompleteAudioCheckRequest struct {
	Surah         int16      `json:"surah" minimum:"1" maximum:"114"`
	TextVersionID *uuid.UUID `json:"text_version_id,omitempty" format:"uuid" doc:"The text that was read. None for Arabic."`
	FilesSHA256   string     `json:"files_sha256" pattern:"^[0-9a-f]{64}$" doc:"Of the files that were checked, as get-reciter-surah gave it. If there are others by now, it is refused."`
	Bismillah     *string    `json:"bismillah,omitempty" enum:"separate,inside_first_ayah" doc:"Is the Bismillah heard in the file of the first Ayah (REC-18)? Needed for every Surah but 1 and 9. Nothing is suggested: whoever listened says it."`
}

// CompleteAudioCheck says that the files of a Surah may be published. It holds as long as
// they are the same, and somebody's listening to them does.
func (s *Service) CompleteAudioCheck(ctx context.Context, who audit.Actor, reciter uuid.UUID, req CompleteAudioCheckRequest) (SurahOffer, error) {
	version := staff.OrNull(req.TextVersionID)
	if (req.Bismillah == nil) != (req.Surah == 1 || req.Surah == 9) {
		return SurahOffer{}, errBismillah
	}
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		r, err := lockReciter(ctx, tx, reciter, catalog.OpenSources)
		if err != nil {
			return nil, err
		}
		if !isArabic(r) && !version.Valid {
			return nil, errTextNotSaid
		}
		if err := ownText(ctx, tx.Queries, r, version); err != nil {
			return nil, err
		}
		has, err := standingOf(ctx, tx.Queries, reciter, req.Surah, version)
		switch {
		case err != nil:
			return nil, err
		case has.FilesSha256 == "":
			return nil, errNotWhole
		case has.FilesSha256 != req.FilesSHA256:
			return nil, errFilesChanged
		case has.OpenFindings > 0:
			return nil, errOpenFindings
		}
		listened, err := tx.ListListeningChecksThatHold(ctx, sqlcdb.ListListeningChecksThatHoldParams{
			ReciterID: reciter, SurahID: req.Surah, TextVersionID: version, FilesSha256: req.FilesSHA256,
		})
		if err != nil {
			return nil, err
		}
		if len(listened) == 0 {
			return nil, errNotListened
		}
		row, err := tx.CreateAudioCheck(ctx, sqlcdb.CreateAudioCheckParams{
			ReciterID: reciter, SurahID: req.Surah, TextVersionID: version, FilesSha256: req.FilesSHA256,
			ListeningCheckID: listened[0].ID, Bismillah: req.Bismillah, CreatedBy: staff.ActorID(who),
		})
		if err != nil {
			return nil, err
		}
		return staff.Changed("audio_check.complete", "audio_check", row.ID, nil, row)
	})
	if err != nil {
		return SurahOffer{}, err
	}
	return s.offerOf(ctx, reciter, req.Surah, version)
}
