package recitation

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Handler owns the part of /v1/admin that is about the recitations.
type Handler struct {
	svc   *Service
	guard *httpmw.Guard
}

// NewHandler is the fx constructor.
func NewHandler(svc *Service, guard *httpmw.Guard) *Handler {
	return &Handler{svc: svc, guard: guard}
}

var _ router.Registrar = (*Handler)(nil)

// zipTime is enough for 200 MB with 1 Mbit/s, which is a long Surah.
const zipTime = 30 * time.Minute

type (
	recitersInput struct {
		pagination.Query
		ReciterFilter
	}
	reciterSurahsInput struct {
		staff.IDInput
		TextChoice
	}
	ofReciterInput struct {
		staff.IDInput
		pagination.Query
	}
	listeningChecksInput struct {
		staff.IDInput
		pagination.Query
		ListeningCheckFilter
	}
	audioFilesInput struct {
		pagination.Query
		AudioFileFilter
	}
	audioUploadsInput struct {
		pagination.Query
		AudioUploadFilter
	}
	audioInput struct {
		staff.FileInput
		AudioUploadRequest
	}
	audioZipInput struct {
		staff.FileInput
		AudioZipRequest
	}
)

// Register satisfies router.Registrar. No path in which something is written names a Surah or
// an Ayah: nothing writes to the text.
func (h *Handler) Register(api huma.API) {
	s := h.svc
	op := func(permission, id, method, path, summary string, status int) huma.Operation {
		return h.guard.Permission(permission, huma.Operation{
			OperationID: id, Method: method, Path: "/v1/admin" + path,
			Summary: summary, Tags: []string{"recitation"}, DefaultStatus: status,
		})
	}
	const (
		get, post, patch      = http.MethodGet, http.MethodPost, http.MethodPatch
		ok, created, accepted = http.StatusOK, http.StatusCreated, http.StatusAccepted
	)

	huma.Register(api, op("reciter:view", "list-reciters", get, "/reciters", "List Reciters", ok),
		staff.Reads(func(ctx context.Context, in *recitersInput) (pagination.Page[ReciterView], error) {
			items, total, err := s.Reciters(ctx, in.Query, in.ReciterFilter)
			return staff.PageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("reciter:view", "get-reciter", get, "/reciters/{id}", "One Reciter", ok), staff.ByID(s.Reciter))
	huma.Register(api, op("reciter:create", "create-reciter", post, "/reciters", "Add a Reciter, as a draft", created), staff.Creates(s.CreateReciter))
	huma.Register(api, op("reciter:update", "update-reciter", patch, "/reciters/{id}",
		"Change the name of a Reciter, or what is read", ok), staff.ChangesWith(s.UpdateReciter))
	huma.Register(api, op("reciter:disable", "disable-reciter", post, "/reciters/{id}/disable", "Take a Reciter out at once", ok), staff.ChangesByID(s.DisableReciter))
	huma.Register(api, op("reciter:disable", "enable-reciter", post, "/reciters/{id}/enable", "Make a draft of a disabled Reciter", ok), staff.ChangesByID(s.EnableReciter))

	huma.Register(api, op("reciter:view", "list-voice-confirmations", get, "/reciters/{id}/voice-confirmations", "Who confirmed that this voice is human", ok),
		staff.Reads(func(ctx context.Context, in *ofReciterInput) (pagination.Page[VoiceConfirmationView], error) {
			items, total, err := s.VoiceConfirmations(ctx, in.ID, in.Query)
			return staff.PageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("source:update", "create-voice-confirmation", post, "/reciters/{id}/voice-confirmations",
		"Write down that this voice is human", created), staff.ChangesWith(s.ConfirmVoice))
	huma.Register(api, op("source:update", "withdraw-voice-confirmation", post, "/voice-confirmations/{id}/withdraw",
		"End a voice confirmation for good", ok), staff.Because(s.WithdrawVoiceConfirmation))
	huma.Register(api, op("source:update", "get-voice-evidence", get, "/voice-confirmations/{id}/evidence",
		"Addresses of the letter and the raw takes, for a few minutes", ok), staff.ByID(s.EvidenceOf))
	huma.Register(api, h.guard.Uploads(staff.Uploaded(op("source:update", "upload-raw-take", post, "/reciters/{id}/raw-takes",
		"Upload a sample of the raw takes: WAV, FLAC or MP3", created))), staff.Reads(func(ctx context.Context, in *staff.FileInput) (RawTake, error) {
		return s.ReceiveTake(ctx, in.ID, in.Stream())
	}))

	huma.Register(api, op("reciter:view", "list-listening-checks", get, "/reciters/{id}/listening-checks", "Who listened to which Surah", ok),
		staff.Reads(func(ctx context.Context, in *listeningChecksInput) (pagination.Page[ListeningCheckView], error) {
			items, total, err := s.ListeningChecks(ctx, in.ID, in.Query, in.ListeningCheckFilter)
			return staff.PageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("reciter:update", "create-listening-check", post, "/reciters/{id}/listening-checks",
		"Write down that somebody listened to a whole Surah", created), staff.ChangesWith(s.AddListeningCheck))
	huma.Register(api, op("reciter:update", "withdraw-listening-check", post, "/listening-checks/{id}/withdraw",
		"End a listening check for good", ok), staff.Because(s.WithdrawListeningCheck))

	huma.Register(api, op("audio_file:view", "list-reciter-surahs", get, "/reciters/{id}/surahs", "What is there of all 114 Surahs", ok),
		staff.Reads(func(ctx context.Context, in *reciterSurahsInput) (ReciterSurahs, error) {
			return s.Surahs(ctx, in.ID, in.TextChoice)
		}))
	huma.Register(api, op("audio_file:view", "get-reciter-surah", get, "/reciters/{id}/surahs/{surah}", "The files of one Surah, with their measures and findings", ok),
		staff.Reads(s.Surah))
	huma.Register(api, op("audio_file:view", "list-audio-files", get, "/audio-files", "List audio files, also those that were replaced", ok),
		staff.Reads(func(ctx context.Context, in *audioFilesInput) (pagination.Page[AudioFileView], error) {
			items, total, err := s.AudioFiles(ctx, in.Query, in.AudioFileFilter)
			return staff.PageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("audio_file:view", "get-audio-file-address", get, "/audio-files/{id}/address", "Where to listen to a file, for a few minutes", ok), staff.ByID(s.ListenTo))
	huma.Register(api, op("audio_file:view", "get-audio-file-cover", get, "/audio-files/{id}/cover", "The picture that lies in a file", ok), staff.ByID(s.CoverOf))
	huma.Register(api, op("audio_file:view", "list-audio-uploads", get, "/audio-uploads", "What became of uploads", ok),
		staff.Reads(func(ctx context.Context, in *audioUploadsInput) (pagination.Page[AudioUploadView], error) {
			items, total, err := s.AudioUploads(ctx, in.Query, in.AudioUploadFilter)
			return staff.PageOf(in.Query, items, total, err)
		}))

	huma.Register(api, h.guard.Uploads(staff.Uploaded(op("audio_file:upload", "upload-audio", post, "/reciters/{id}/audio",
		"Upload one MP3. A job measures it: ask list-audio-uploads what became of it", accepted))),
		staff.Writes(func(ctx context.Context, who audit.Actor, in *audioInput) (AudioUploadBatch, error) {
			return s.UploadAudio(ctx, who, in.ID, in.AudioUploadRequest, in.Stream())
		}))
	huma.Register(api, h.guard.UploadsWithin(zipTime, staff.Uploaded(op("audio_file:upload", "upload-audio-zip", post, "/reciters/{id}/audio-zip",
		"Upload a whole Surah as a zip with 001.mp3, 002.mp3 and so on. It is taken whole or not at all", accepted))),
		staff.Writes(func(ctx context.Context, who audit.Actor, in *audioZipInput) (AudioUploadBatch, error) {
			return s.UploadZip(ctx, who, in.ID, in.AudioZipRequest, in.Stream())
		}))
}
