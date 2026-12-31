package recitation

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"
	"golang.org/x/sync/errgroup"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
)

// The states of an upload; the migration says how they follow each other.
const (
	storing  = "storing"
	waiting  = "waiting"
	measured = "measured"
	accepted = "accepted"
)

const (
	perAyah = 5 << 20 // ADM-8
	atOnce  = 8       // files that are read or stored side by side
)

// AudioUploadRequest says which Ayahs one MP3 holds.
type AudioUploadRequest struct {
	Surah    int16 `query:"surah" required:"true" minimum:"1" maximum:"114"`
	AyahFrom int16 `query:"ayah_from" required:"true" minimum:"0" maximum:"286" doc:"0 for the Bismillah of the Surah, which 1 and 9 do not have."`
	AyahTo   int16 `query:"ayah_to" required:"true" minimum:"0" maximum:"286" doc:"The last Ayah in the file. More than one only where the text that was read joins them."`
	TextRead
}

// AudioZipRequest says which Surah the files of a zip are.
type AudioZipRequest struct {
	Surah int16 `query:"surah" required:"true" minimum:"1" maximum:"114"`
	TextRead
}

// AudioUploadBatch is the answer to a file, or to a zip.
type AudioUploadBatch struct {
	BatchID uuid.UUID `json:"batch_id" format:"uuid" doc:"The uploads with this batch_id say what became of the files."`
	Files   int       `json:"files"`
}

// part is one file on its way: a file on our disk, or one in a zip there. Whoever opens it
// closes it, which may happen twice.
type part struct {
	from, to int16
	sha      string
	bytes    int64
	open     func() (*storage.File, error)
}

// UploadAudio takes one MP3 (ADM-8). It is stored as it came; a job measures it, and only then
// is it a file of the Reciter.
func (s *Service) UploadAudio(ctx context.Context, who audit.Actor, reciter uuid.UUID, about AudioUploadRequest, body io.Reader) (AudioUploadBatch, error) {
	read, err := s.beforeReceiving(ctx, reciter, about.Surah, about.TextRead)
	if err != nil {
		return AudioUploadBatch{}, err
	}
	if _, err := read.find(about.AyahFrom, about.AyahTo); err != nil {
		return AudioUploadBatch{}, err
	}
	f, err := staff.Receive(body, limitOf(about.AyahFrom, about.AyahTo), errAudioTooLarge)
	if err != nil {
		return AudioUploadBatch{}, err
	}
	defer func() { _ = f.Close() }()
	if err := looksRight(f); err != nil {
		if no, ok := errors.AsType[*media.Refusal](err); ok {
			return AudioUploadBatch{}, httperr.New(http.StatusUnprocessableEntity, no.Code, no.Message)
		}
		return AudioUploadBatch{}, err
	}
	one := part{from: about.AyahFrom, to: about.AyahTo, sha: f.SHA256, bytes: f.Size, open: func() (*storage.File, error) { return f, nil }}
	return s.take(ctx, who, reciter, about.Surah, about.TextRead, []part{one}, map[string]any{"ayahs": rangeOf(one.from, one.to), "sha256": f.SHA256})
}

func limitOf(from, to int16) int64 { return int64(to-from+1) * perAyah }

func rangeOf(from, to int16) string {
	if from == to {
		return fmt.Sprint(from)
	}
	return fmt.Sprintf("%d-%d", from, to)
}

// beforeReceiving refuses what is wrong already, before anybody waits for a large file.
func (s *Service) beforeReceiving(ctx context.Context, reciter uuid.UUID, surah int16, said TextRead) (whatWasRead, error) {
	r, err := s.q.GetReciter(ctx, reciter)
	if r, err = staff.Held(r, err, errReciterNotFound); err != nil {
		return whatWasRead{}, err
	}
	if err := takesFiles(r); err != nil {
		return whatWasRead{}, err
	}
	return readBy(ctx, s.q, r, surah, said)
}

// The mean of all frames is a little less than what an encoder was told, since a frame has
// whole bytes.
const leastBitRate, mostBitRate = 63_000, 193_000

// looksRight says what can be said without decoding a sound (REC-11). The job has the last word.
func looksRight(f *storage.File) error {
	a, err := media.Look(f.Path())
	if err != nil {
		return err
	}
	if a.SHA256 != f.SHA256 || a.Bytes != f.Size {
		return fmt.Errorf("recitation: %s is not what was received", f.Path())
	}
	return bitRateFits(a.BitRate)
}

func bitRateFits(perSecond int) error {
	if perSecond < leastBitRate || perSecond > mostBitRate {
		return &media.Refusal{Code: "bit_rate", Message: fmt.Sprintf("it has %d kbps, and 64 to 192 are allowed. Export it anew from the original, and never from this file", (perSecond+500)/1000)}
	}
	return nil
}

// take stores the files of one request, all of them or none. First come the rows, so that no
// file is ever in the store that nobody knows about. Then the files are stored while the
// Sources are held, and only with the last of them does anything wait for the job. A program
// that ends in the middle leaves rows that TidyUp gives up.
func (s *Service) take(ctx context.Context, who audit.Actor, reciter uuid.UUID, surah int16, said TextRead, parts []part, more map[string]any) (AudioUploadBatch, error) {
	batch := uuid.New()
	if err := s.reserve(ctx, who, batch, reciter, surah, said, parts); err != nil {
		return AudioUploadBatch{}, err
	}
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		if _, err := lockForUpload(ctx, tx, reciter); err != nil {
			return nil, err
		}
		rows, err := tx.ListUploadsOfBatch(ctx, batch)
		if err != nil {
			return nil, err
		}
		// Meanwhile somebody may have changed what the Reciter reads.
		if len(rows) != len(parts) || slices.ContainsFunc(rows, func(u sqlcdb.AudioUpload) bool { return u.State != storing }) {
			return nil, errOvertaken
		}
		if err := s.store(ctx, rows, parts); err != nil {
			return nil, err
		}
		if n, err := tx.SetBatchWaiting(ctx, batch); err != nil || n != int64(len(parts)) {
			return nil, cmp.Or(err, error(errOvertaken))
		}
		measure := make([]river.JobArgs, len(rows))
		bytes := int64(0)
		for i, u := range rows {
			measure[i] = MeasureArgs{UploadID: u.ID}
			bytes += u.Bytes
		}
		if err := queue.OnceEach(ctx, s.jobs, tx.Pgx, measure); err != nil {
			return nil, err
		}
		// No word of a text, and no note: the audit log outlives a purge.
		changes := map[string]any{"reciter_id": reciter, "surah": surah, "files": len(parts), "bytes": bytes}
		if v := rows[0]; v.TextVersionID.Valid {
			changes["read_from"], changes["evidence"] = staff.IDOrNil(v.TextVersionID), v.Evidence
		}
		for k, v := range more {
			changes[k] = v
		}
		return &staff.Change{Action: "audio_upload.create", Subject: "audio_upload", ID: batch, Changes: changes}, nil
	})
	if err != nil {
		s.giveUp(ctx, batch)
		return AudioUploadBatch{}, staff.StoreError(err)
	}
	return AudioUploadBatch{BatchID: batch, Files: len(parts)}, nil
}

// reserve writes the rows. Which text was read is asked once more here, under the lock: the
// Reciter may have changed since, and a row has to hold the fingerprints of now.
func (s *Service) reserve(ctx context.Context, who audit.Actor, batch, reciter uuid.UUID, surah int16, said TextRead, parts []part) error {
	return db.InTx(ctx, s.pool, func(tx db.Tx) error {
		r, err := lockForUpload(ctx, tx, reciter)
		if err != nil {
			return err
		}
		read, err := readBy(ctx, tx.Queries, r, surah, said)
		if err != nil {
			return err
		}
		p := sqlcdb.CreateAudioUploadsParams{
			BatchID: batch, ReciterID: reciter, SurahID: surah, TextVersionID: read.version,
			Evidence: read.evidence, EvidenceNote: read.note, RecordedOn: read.recordedOn, CreatedBy: staff.ActorID(who),
		}
		for _, one := range parts {
			passage, err := read.find(one.from, one.to)
			if err != nil {
				return err
			}
			p.AyahsFrom, p.AyahsTo = append(p.AyahsFrom, one.from), append(p.AyahsTo, one.to)
			p.Bytes, p.Sha256s, p.TextSha256s = append(p.Bytes, one.bytes), append(p.Sha256s, one.sha), append(p.TextSha256s, passage.TextSha256)
		}
		rows, err := tx.CreateAudioUploads(ctx, p)
		if err == nil && len(rows) != len(parts) {
			err = fmt.Errorf("recitation: %d rows for %d files", len(rows), len(parts))
		}
		return err
	})
}

// store puts the files where their rows say. The same file again is no error.
func (s *Service) store(ctx context.Context, rows []sqlcdb.AudioUpload, parts []part) error {
	key := map[int16]sqlcdb.AudioUpload{}
	for _, u := range rows {
		key[u.AyahFrom] = u
	}
	group, ctx := errgroup.WithContext(ctx)
	group.SetLimit(atOnce)
	for _, one := range parts {
		group.Go(func() error {
			f, err := one.open()
			if err != nil {
				return err
			}
			defer func() { _ = f.Close() }()
			u := key[one.from]
			if f.SHA256 != u.Sha256 || f.Size != u.Bytes || one.to != u.AyahTo {
				return fmt.Errorf("recitation: the file for %d:%d is not the one that was looked at", u.SurahID, u.AyahFrom)
			}
			return s.files.Put(ctx, storage.Private, u.ObjectKey, f, storage.PutOptions{ContentType: "audio/mpeg"})
		})
	}
	return group.Wait()
}

// giveUp lets go of the rows of a request that failed, so that nobody waits for them. If this
// fails too, TidyUp does it.
func (s *Service) giveUp(ctx context.Context, batch uuid.UUID) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	if _, err := s.q.DiscardStoring(ctx, batch); err != nil {
		s.log.WarnContext(ctx, "an upload that failed still seems to go on", "batch_id", batch, "err", err)
	}
}

// AudioUploadView is a file on its way, or what became of it.
type AudioUploadView struct {
	ID            uuid.UUID  `json:"id" format:"uuid"`
	BatchID       uuid.UUID  `json:"batch_id" format:"uuid" doc:"The same for all files of a zip, which is taken whole or not at all."`
	ReciterID     uuid.UUID  `json:"reciter_id" format:"uuid"`
	Surah         int16      `json:"surah"`
	AyahFrom      int16      `json:"ayah_from"`
	AyahTo        int16      `json:"ayah_to"`
	State         string     `json:"state" enum:"storing,waiting,measured,accepted,refused,discarded" doc:"storing, waiting: it is not measured yet. measured: others of its zip are not. accepted: it is a file of the Reciter. discarded: it did not arrive whole, or what the Reciter reads was changed."`
	Bytes         int64      `json:"bytes"`
	SHA256        string     `json:"sha256"`
	ProblemCode   string     `json:"problem_code" doc:"Why it was refused."`
	Problem       string     `json:"problem" doc:"The same, for people."`
	ReadFrom      *uuid.UUID `json:"read_from" format:"uuid" doc:"Null for Arabic."`
	Evidence      string     `json:"evidence" enum:",publisher_statement,own_recording,listening,same_words"`
	EvidenceNote  string     `json:"evidence_note"`
	RecordedOn    *string    `json:"recorded_on" format:"date"`
	CreatedBy     *uuid.UUID `json:"created_by" format:"uuid"`
	CreatedByName *string    `json:"created_by_name"`
	CreatedAt     time.Time  `json:"created_at"`
	FinishedAt    *time.Time `json:"finished_at"`
}

func audioUploadView(row sqlcdb.ListAudioUploadsRow) AudioUploadView {
	u := row.AudioUpload
	return AudioUploadView{
		ID: u.ID, BatchID: u.BatchID, ReciterID: u.ReciterID, Surah: u.SurahID, AyahFrom: u.AyahFrom, AyahTo: u.AyahTo, State: u.State,
		Bytes: u.Bytes, SHA256: u.Sha256, ProblemCode: u.ProblemCode, Problem: u.Problem, ReadFrom: staff.IDOrNil(u.TextVersionID),
		Evidence: u.Evidence, EvidenceNote: u.EvidenceNote, RecordedOn: staff.DayOrNil(u.RecordedOn),
		CreatedBy: staff.IDOrNil(u.CreatedBy), CreatedByName: row.CreatedByName, CreatedAt: u.CreatedAt, FinishedAt: staff.TimeOrNil(u.FinishedAt),
	}
}

// AudioUploadFilter narrows the list.
type AudioUploadFilter struct {
	ReciterID param.ID `query:"reciter_id" format:"uuid" doc:"This or batch_id is needed."`
	BatchID   param.ID `query:"batch_id" format:"uuid"`
	Surah     int16    `query:"surah" minimum:"0" maximum:"114" doc:"0 for all."`
	State     string   `query:"state" enum:"storing,waiting,measured,accepted,refused,discarded"`
}

// AudioUploads lists them, the last one first.
func (s *Service) AudioUploads(ctx context.Context, page pagination.Query, f AudioUploadFilter) ([]AudioUploadView, int64, error) {
	if f.ReciterID.Ptr() == nil && f.BatchID.Ptr() == nil {
		return nil, 0, errTooMany
	}
	rows, err := s.q.ListAudioUploads(ctx, sqlcdb.ListAudioUploadsParams{
		ReciterID: staff.OrNull(f.ReciterID.Ptr()), BatchID: staff.OrNull(f.BatchID.Ptr()), SurahID: surahOrNil(f.Surah), State: staff.TextOrNil(f.State),
		PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, audioUploadView, func(r sqlcdb.ListAudioUploadsRow) int64 { return r.Total })
	return items, total, err
}

func surahOrNil(n int16) *int16 {
	if n == 0 {
		return nil
	}
	return &n
}

// measures is what the job writes into the row, and what audio_files is then made of. The
// names are those of its columns.
type measures struct {
	DurationMS       int64    `json:"duration_ms"`
	LoudnessLUFS     float64  `json:"loudness_lufs"`
	TruePeakDB       float64  `json:"true_peak_db"`
	BitRate          int      `json:"bit_rate"`
	SampleRate       int      `json:"sample_rate"`
	Channels         int      `json:"channels"`
	SilenceStartMS   int64    `json:"silence_start_ms"`
	SilenceEndMS     int64    `json:"silence_end_ms"`
	SilenceInsideMS  int64    `json:"silence_inside_ms"`
	FullScaleSamples int      `json:"full_scale_samples"`
	NoiseDB          float64  `json:"noise_db"`
	AbruptEnd        bool     `json:"abrupt_end"`
	TagBytes         int64    `json:"tag_bytes"`
	StrayBytes       int64    `json:"stray_bytes"`
	Findings         []string `json:"findings"`
	// Of which file: the database compares them with its row.
	SHA256 string `json:"sha256"`
	Bytes  int64  `json:"bytes"`
}

func measuresOf(a *media.Audio) ([]byte, error) {
	m := measures{
		DurationMS: a.DurationMS, LoudnessLUFS: a.LoudnessLUFS, TruePeakDB: a.TruePeakDB, BitRate: a.BitRate, SampleRate: a.SampleRate, Channels: a.Channels,
		SilenceStartMS: a.SilenceStartMS, SilenceEndMS: a.SilenceEndMS, SilenceInsideMS: a.SilenceInsideMS, FullScaleSamples: a.FullScaleSamples,
		NoiseDB: a.NoiseDB, AbruptEnd: a.AbruptEnd, TagBytes: a.TagBytes, StrayBytes: a.StrayBytes, Findings: a.Findings, SHA256: a.SHA256, Bytes: a.Bytes,
	}
	if m.Findings == nil {
		m.Findings = []string{}
	}
	return json.Marshal(m)
}
