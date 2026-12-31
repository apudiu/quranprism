package recitation

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
)

// listenFor is how long the address of a file works: longer than the longest Ayahs last.
const listenFor = 15 * time.Minute

// sameBytes is the finding that this very file stands in another place, too. Everything else
// that is found is written when a file is measured; this one comes and goes with the others.
const sameBytes = "same_bytes"

// SameBytes is another place with the very same file.
type SameBytes struct {
	Surah     int16 `json:"surah"`
	AyahFrom  int16 `json:"ayah_from"`
	AyahTo    int16 `json:"ayah_to"`
	SameWords bool  `json:"same_words" doc:"The words there are the same, so it may be meant."`
}

// AudioFileView is a file with what was measured of it.
type AudioFileView struct {
	ID               uuid.UUID   `json:"id" format:"uuid"`
	ReciterID        uuid.UUID   `json:"reciter_id" format:"uuid"`
	Surah            int16       `json:"surah"`
	AyahFrom         int16       `json:"ayah_from" doc:"0 for the Bismillah."`
	AyahTo           int16       `json:"ayah_to"`
	Kind             string      `json:"kind" enum:"hosted,streamed"`
	URL              *string     `json:"url" doc:"At the Source, when it is streamed."`
	SHA256           string      `json:"sha256"`
	Bytes            int64       `json:"bytes"`
	DurationMS       int32       `json:"duration_ms"`
	LoudnessLUFS     float64     `json:"loudness_lufs"`
	TruePeakDB       float64     `json:"true_peak_db"`
	BitRate          int32       `json:"bit_rate" doc:"Per second, the mean of the whole file."`
	SampleRate       int32       `json:"sample_rate"`
	Channels         int16       `json:"channels"`
	SilenceStartMS   int32       `json:"silence_start_ms"`
	SilenceEndMS     int32       `json:"silence_end_ms"`
	SilenceInsideMS  int32       `json:"silence_inside_ms" doc:"The longest one between the ends."`
	FullScaleSamples int32       `json:"full_scale_samples" doc:"Samples within 1 dB of the loudest that a file can hold. Thousands in each second are the cut tops of waves."`
	NoiseDB          float64     `json:"noise_db" doc:"What the quietest tenth of the file stays below."`
	AbruptEnd        bool        `json:"abrupt_end" doc:"The sound stops instead of fading: listen whether a word is missing."`
	TagBytes         int32       `json:"tag_bytes"`
	StrayBytes       int32       `json:"stray_bytes"`
	Findings         []string    `json:"findings" enum:"cover,tags,trailing_bytes,silence_unclear,same_bytes"`
	SameBytesAs      []SameBytes `json:"same_bytes_as" doc:"Where else this Reciter has the very same file now. One of them is most likely wrong, unless the words are the same."`
	ReadFrom         *uuid.UUID  `json:"read_from" format:"uuid" doc:"The text version that was read. Null for Arabic."`
	Evidence         string      `json:"evidence" enum:",publisher_statement,own_recording,listening,same_words"`
	EvidenceNote     string      `json:"evidence_note"`
	IsCurrent        bool        `json:"is_current" doc:"False since another file took its place, or the way of reading changed."`
	SupersededAt     *time.Time  `json:"superseded_at"`
	CreatedAt        time.Time   `json:"created_at"`
}

func audioFileView(row sqlcdb.ListAudioFilesRow) AudioFileView {
	f, twins := row.AudioFile, []SameBytes{}
	_ = json.Unmarshal(row.Twins, &twins) // the query made it, and a test reads it
	findings := f.Findings
	if len(twins) > 0 && f.IsCurrent {
		findings = append(findings, sameBytes)
	}
	return AudioFileView{
		ID: f.ID, ReciterID: f.ReciterID, Surah: f.SurahID, AyahFrom: f.AyahFrom, AyahTo: f.AyahTo, Kind: f.Kind, URL: f.Url, SHA256: f.Sha256, Bytes: f.Bytes,
		DurationMS: f.DurationMs, LoudnessLUFS: f.LoudnessLufs, TruePeakDB: f.TruePeakDb, BitRate: f.BitRate, SampleRate: f.SampleRate, Channels: f.Channels,
		SilenceStartMS: f.SilenceStartMs, SilenceEndMS: f.SilenceEndMs, SilenceInsideMS: f.SilenceInsideMs, FullScaleSamples: f.FullScaleSamples,
		NoiseDB: f.NoiseDb, AbruptEnd: f.AbruptEnd, TagBytes: f.TagBytes, StrayBytes: f.StrayBytes, Findings: findings, SameBytesAs: twins,
		ReadFrom: staff.IDOrNil(f.TextVersionID), Evidence: f.Evidence, EvidenceNote: f.EvidenceNote,
		IsCurrent: f.IsCurrent, SupersededAt: staff.TimeOrNil(f.SupersededAt), CreatedAt: f.CreatedAt,
	}
}

// AudioFileFilter narrows the list.
type AudioFileFilter struct {
	ReciterID param.ID `query:"reciter_id" required:"true" format:"uuid"`
	Surah     int16    `query:"surah" minimum:"0" maximum:"114" doc:"0 for all."`
	Current   string   `query:"current" enum:"true,false" doc:"false: only those that others have replaced, which are kept."`
}

// AudioFiles lists them by place, the current one first.
func (s *Service) AudioFiles(ctx context.Context, page pagination.Query, f AudioFileFilter) ([]AudioFileView, int64, error) {
	rows, err := s.q.ListAudioFiles(ctx, sqlcdb.ListAudioFilesParams{
		ReciterID: staff.OrNull(f.ReciterID.Ptr()), SurahID: surahOrNil(f.Surah), IsCurrent: staff.YesOrNo(f.Current),
		PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, audioFileView, func(r sqlcdb.ListAudioFilesRow) int64 { return r.Total })
	return items, total, err
}

func (s *Service) audioFile(ctx context.Context, id uuid.UUID) (sqlcdb.AudioFile, error) {
	rows, err := s.q.ListAudioFiles(ctx, sqlcdb.ListAudioFilesParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errFileNotFound)
	return row.AudioFile, err
}

// ListenTo is an address at which staff can listen to a file, which ends soon, or that at the
// Source. Whoever asked for it may clear what was found in the file.
func (s *Service) ListenTo(ctx context.Context, who audit.Actor, id uuid.UUID) (staff.DocumentAddress, error) {
	f, err := s.audioFile(ctx, id)
	if err != nil {
		return staff.DocumentAddress{}, err
	}
	if err := s.opened(ctx, who, id, "sound"); err != nil {
		return staff.DocumentAddress{}, err
	}
	if f.ObjectKey == nil {
		return staff.DocumentAddress{URL: *f.Url, ExpiresAt: time.Now().Add(listenFor)}, nil
	}
	return staff.AddressOf(ctx, s.files, *f.ObjectKey, listenFor, "")
}

// AudioCover is the picture that lies in a file.
type AudioCover struct {
	ContentType string `json:"content_type" enum:"image/jpeg,image/png,image/gif,image/webp"`
	Data        []byte `json:"data" doc:"In base64: it is shown to staff here and nowhere else."`
}

// CoverOf shows the picture in a file, which is served to everybody together with it (S54).
func (s *Service) CoverOf(ctx context.Context, who audit.Actor, id uuid.UUID) (AudioCover, error) {
	row, err := s.audioFile(ctx, id)
	if err != nil {
		return AudioCover{}, err
	}
	if row.ObjectKey == nil {
		return AudioCover{}, errStreamed
	}
	f, err := s.files.Fetch(ctx, storage.Private, *row.ObjectKey, row.Bytes)
	if err != nil {
		return AudioCover{}, staff.StoreError(err)
	}
	defer func() { _ = f.Close() }()
	picture, err := media.CoverOf(f.Path())
	if err != nil {
		return AudioCover{}, err
	}
	if picture == nil {
		return AudioCover{}, errNoCover
	}
	return AudioCover{ContentType: picture.Type, Data: picture.Data}, s.opened(ctx, who, id, cover)
}

// AyahRange are Ayahs that follow each other.
type AyahRange struct {
	From int16 `json:"from"`
	To   int16 `json:"to"`
}

// SurahStanding says how far one Surah of a Reciter is.
type SurahStanding struct {
	Surah      int16       `json:"surah"`
	Passages   int         `json:"passages" doc:"How many files the Surah needs, without the Bismillah."`
	Present    int         `json:"present" doc:"How many of them are there."`
	Missing    []AyahRange `json:"missing"`
	Bismillah  string      `json:"bismillah" enum:"none,missing,present" doc:"The file of its own for the Bismillah, which may be missing. none: there cannot be one."`
	Measuring  int         `json:"measuring" doc:"Files that arrived and are not taken yet."`
	Refused    int         `json:"refused" doc:"Places whose last upload was refused, whatever is there from before."`
	OtherText  int64       `json:"other_text" doc:"Current files for the words of other versions of the text."`
	IsListened bool        `json:"is_listened" doc:"There is a listening check that holds."`
}

// ReciterSurahs is all of a Reciter at a glance, for one text.
type ReciterSurahs struct {
	TextVersionID *uuid.UUID      `json:"text_version_id" format:"uuid" doc:"What is asked about: the newest text of the Edition unless another one was named. Null for Arabic, and while the Edition has no text."`
	Items         []SurahStanding `json:"items" doc:"All 114, or none while the Edition has no text."`
}

// TextChoice names the text that a recording is looked at for.
type TextChoice struct {
	TextVersionID param.ID `query:"text_version_id" format:"uuid" doc:"The newest that passed its check when left out."`
}

// textToLookAt is the version that was asked for, or the newest. none says that there is no
// text at all: an Edition stays published after its last text was withdrawn or refused.
func (s *Service) textToLookAt(ctx context.Context, r sqlcdb.Reciter, choice TextChoice) (id pgtype.UUID, none bool, err error) {
	if isArabic(r) {
		if choice.TextVersionID.Ptr() != nil {
			return id, false, errOneArabicText
		}
		return id, false, nil
	}
	if choice.TextVersionID.Ptr() != nil {
		return staff.OrNull(choice.TextVersionID.Ptr()), false, nil
	}
	newest, err := s.q.NewestTextOf(ctx, r.EditionID.Bytes)
	if err != nil || len(newest) == 0 {
		return id, true, err
	}
	return staff.Given(newest[0].ID), false, nil
}

// Surahs says of all 114 what is there, what is missing, what is on its way and what was refused.
func (s *Service) Surahs(ctx context.Context, reciter uuid.UUID, choice TextChoice) (ReciterSurahs, error) {
	r, err := s.q.GetReciter(ctx, reciter)
	if r, err = staff.Held(r, err, errReciterNotFound); err != nil {
		return ReciterSurahs{}, err
	}
	version, none, err := s.textToLookAt(ctx, r, choice)
	if err != nil || none {
		return ReciterSurahs{Items: []SurahStanding{}}, err
	}
	rows, err := s.q.ListRecording(ctx, sqlcdb.ListRecordingParams{ReciterID: reciter, TextVersionID: version})
	if err != nil {
		return ReciterSurahs{}, fmt.Errorf("recitation: surahs: %w", err)
	}
	if len(rows) == 0 {
		return ReciterSurahs{}, errNoSuchText
	}
	out := ReciterSurahs{TextVersionID: staff.IDOrNil(version), Items: standings(rows)}
	files, err := s.q.CountCurrentFiles(ctx, reciter)
	if err != nil {
		return ReciterSurahs{}, err
	}
	for _, n := range files {
		at := &out.Items[n.SurahID-1]
		at.OtherText = n.Files - int64(at.Present)
		if at.Bismillah == "present" {
			at.OtherText--
		}
	}
	listened, err := s.q.ListSurahsListenedTo(ctx, sqlcdb.ListSurahsListenedToParams{ReciterID: reciter, TextVersionID: version})
	for _, n := range listened {
		out.Items[n-1].IsListened = true
	}
	return out, err
}

// standings adds up the passages, which come in order. Every Surah has some.
func standings(rows []sqlcdb.ListRecordingRow) []SurahStanding {
	out := make([]SurahStanding, 114)
	for i := range out {
		out[i] = SurahStanding{Surah: int16(i + 1), Missing: []AyahRange{}, Bismillah: "none"}
	}
	for _, p := range rows {
		at := &out[p.SurahID-1]
		if p.UploadState != nil {
			switch *p.UploadState {
			case waiting, measured: // storing is no file yet, and may never be one
				at.Measuring++
			case refused:
				at.Refused++
			}
		}
		there := p.FileID.Valid
		if p.AyahFrom == 0 {
			at.Bismillah = map[bool]string{true: "present", false: "missing"}[there]
			continue
		}
		at.Passages++
		if there {
			at.Present++
			continue
		}
		if last := len(at.Missing) - 1; last >= 0 && at.Missing[last].To == p.AyahFrom-1 {
			at.Missing[last].To = p.AyahTo
		} else {
			at.Missing = append(at.Missing, AyahRange{From: p.AyahFrom, To: p.AyahTo})
		}
	}
	return out
}

// PassageView is one place of a Surah that needs a file.
type PassageView struct {
	AyahFrom int16            `json:"ayah_from" doc:"0 for the Bismillah."`
	AyahTo   int16            `json:"ayah_to"`
	IsRead   bool             `json:"is_read" doc:"False where the translator wrote nothing but added words, and this Reciter does not read them."`
	File     *AudioFileView   `json:"file" doc:"The current one."`
	Upload   *AudioUploadView `json:"upload" doc:"The last one for this place, if it is not a file yet."`
}

// ReciterSurah is one Surah of a Reciter with all of its files.
type ReciterSurah struct {
	Surah         int16           `json:"surah"`
	TextVersionID *uuid.UUID      `json:"text_version_id" format:"uuid"`
	FilesSHA256   *string         `json:"files_sha256" doc:"Of all current files together, for the listening check. Null while one is missing."`
	Passages      []PassageView   `json:"passages"`
	Others        []AudioFileView `json:"others" doc:"Current files for the words of other versions of the text."`
}

// ReciterSurahInput names a Surah of a Reciter.
type ReciterSurahInput struct {
	staff.IDInput
	Surah int16 `path:"surah" minimum:"1" maximum:"114"`
	TextChoice
}

// mostOfASurah is more than the current files of one Surah can be: 287 for each text.
const mostOfASurah = 5000

// Surah shows the files of one Surah, with their measures and findings.
func (s *Service) Surah(ctx context.Context, in *ReciterSurahInput) (ReciterSurah, error) {
	r, err := s.q.GetReciter(ctx, in.ID)
	if r, err = staff.Held(r, err, errReciterNotFound); err != nil {
		return ReciterSurah{}, err
	}
	version, none, err := s.textToLookAt(ctx, r, in.TextChoice)
	if err != nil {
		return ReciterSurah{}, err
	}
	out := ReciterSurah{Surah: in.Surah, TextVersionID: staff.IDOrNil(version), Passages: []PassageView{}, Others: []AudioFileView{}}
	var places []sqlcdb.ListRecordingRow
	if !none {
		if places, err = s.q.ListRecording(ctx, sqlcdb.ListRecordingParams{ReciterID: in.ID, TextVersionID: version, SurahID: &in.Surah}); err != nil {
			return ReciterSurah{}, err
		}
		if len(places) == 0 {
			return ReciterSurah{}, errNoSuchText
		}
		sha, err := s.q.SurahFilesSha256(ctx, sqlcdb.SurahFilesSha256Params{ReciterID: in.ID, TextVersionID: version, SurahID: in.Surah})
		if err != nil {
			return ReciterSurah{}, err
		}
		out.FilesSHA256 = staff.TextOrNil(sha)
	}
	current := true
	files, err := s.q.ListAudioFiles(ctx, sqlcdb.ListAudioFilesParams{ReciterID: staff.Given(in.ID), SurahID: &in.Surah, IsCurrent: &current, PageLimit: mostOfASurah})
	if err != nil {
		return ReciterSurah{}, err
	}
	var onTheirWay []uuid.UUID
	for _, p := range places {
		if p.UploadID.Valid && p.UploadState != nil && *p.UploadState != accepted {
			onTheirWay = append(onTheirWay, p.UploadID.Bytes)
		}
	}
	uploads := map[uuid.UUID]AudioUploadView{}
	if len(onTheirWay) > 0 {
		rows, err := s.q.ListAudioUploads(ctx, sqlcdb.ListAudioUploadsParams{Ids: onTheirWay, PageLimit: int32(len(onTheirWay))})
		if err != nil {
			return ReciterSurah{}, err
		}
		for _, u := range rows {
			uploads[u.AudioUpload.ID] = audioUploadView(u)
		}
	}
	byID := map[uuid.UUID]AudioFileView{}
	for _, f := range files {
		byID[f.AudioFile.ID] = audioFileView(f)
	}
	for _, p := range places {
		view := PassageView{AyahFrom: p.AyahFrom, AyahTo: p.AyahTo, IsRead: p.IsRead}
		if f, ok := byID[p.FileID.Bytes]; ok && p.FileID.Valid {
			view.File = &f
			delete(byID, f.ID)
		}
		if u, ok := uploads[p.UploadID.Bytes]; ok && p.UploadID.Valid {
			view.Upload = &u
		}
		out.Passages = append(out.Passages, view)
	}
	for _, f := range files {
		if other, left := byID[f.AudioFile.ID]; left {
			out.Others = append(out.Others, other)
		}
	}
	return out, nil
}
