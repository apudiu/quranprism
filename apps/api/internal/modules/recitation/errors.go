package recitation

import (
	"net/http"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

var (
	errReciterNotFound      = httperr.New(http.StatusNotFound, "reciter_not_found", "there is no such Reciter")
	errConfirmationNotFound = httperr.New(http.StatusNotFound, "voice_confirmation_not_found", "there is no such voice confirmation")
	errCheckNotFound        = httperr.New(http.StatusNotFound, "listening_check_not_found", "there is no such listening check")
	errFileNotFound         = httperr.New(http.StatusNotFound, "audio_file_not_found", "there is no such file")
	errUploadNotFound       = httperr.New(http.StatusNotFound, "audio_upload_not_found", "there is no such upload")
	errNoCover              = httperr.New(http.StatusNotFound, "no_cover", "there is no picture in this file")

	errNameOrNone    = httperr.Invalid("name", "either a name, or not_named when the publisher names nobody")
	errNoSuchEdition = httperr.Invalid("edition_id", "there is no such Edition")
	errWithdrawn     = httperr.New(http.StatusConflict, "already_withdrawn", "this was withdrawn already")

	errStreamed      = httperr.New(http.StatusConflict, "reciter_is_streamed", "the files of this Reciter are played from the Source, and none is kept here")
	errOvertaken     = httperr.New(http.StatusConflict, "upload_overtaken", "this Reciter was changed while the file arrived: look at it again")
	errAudioTooLarge = httperr.New(http.StatusRequestEntityTooLarge, "audio_too_large", "a file may have 5 MB for each Ayah in it")
	errZipTooLarge   = httperr.New(http.StatusRequestEntityTooLarge, "audio_too_large", "the files of a zip may have 5 MB for each Ayah in them")
	errNoPassage     = httperr.InvalidAs("not_a_passage", "ayah_from", "the text that was read has no passage of just these Ayahs")
	errNothingRead   = httperr.InvalidAs("nothing_to_read", "ayah_from", "this passage has only added words, which this Reciter does not read")

	errTextNotSaid     = httperr.InvalidAs("read_from_missing", "read_from", "say which version of the text was read. If nobody knows, find out first: a recording of other words would go unnoticed")
	errEvidenceNotSaid = httperr.InvalidAs("evidence_missing", "evidence", "say how we know that this text was read")
	errNoteNeeded      = httperr.InvalidAs("evidence_missing", "evidence_note", "say what the evidence is: the letter or page of the publisher, who compared, where the day of the recording is written")
	errDayUnknown      = httperr.InvalidAs("recording_day_unknown", "recorded_on", "without the day of the recording nobody can tell which text was read: find it out, or ask the publisher for a statement")
	errNotOurs         = httperr.InvalidAs("not_our_recording", "evidence", "this Reciter was not recorded for us")
	errOneArabicText   = httperr.Invalid("read_from", "there is one Arabic text: leave out which one was read, and how we know")
	errNoSuchText      = httperr.InvalidAs("text_missing", "read_from", "the Edition of this Reciter has no such text that has passed its check")

	errTakeTooLarge = httperr.New(http.StatusRequestEntityTooLarge, "take_too_large", "a raw take may have 50 MB at most: a sample is enough")
	errTakeUnusable = httperr.New(http.StatusUnprocessableEntity, "take_unusable", "only WAV, FLAC or MP3")
	errTakeMissing  = httperr.InvalidAs("take_missing", "takes", "there is no such raw take of this Reciter: upload it first")
	errNotRecorded  = httperr.New(http.StatusConflict, "not_our_recording", "raw takes are for what was recorded for us")

	errNotWhole        = httperr.New(http.StatusConflict, "surah_not_whole", "there is not a file for every passage of this Surah yet")
	errFilesChanged    = httperr.New(http.StatusConflict, "files_changed", "the files of this Surah are not those that you were shown: listen to the new ones, too")
	errOwnVoice        = httperr.InvalidAs("listened_by_narrator", "listened_by", "the one who listens is somebody else than the narrator, and than who signed for the voice")
	errSignedByAnother = httperr.InvalidAs("signed_by_another", "confirmed_by", "what was recorded for us is signed by the narrator, by the name that the Reciter has here")
	errTooMany         = httperr.InvalidAs("reciter_or_batch_missing", "reciter_id", "say of which Reciter, or of which upload: there are hundreds of thousands")
)

// byConstraint says in words what the database refuses. The rules themselves are in the
// migration and nowhere else.
var byConstraint = map[string]*httperr.E{
	"reciters_slug":                    httperr.Invalid("slug", "small letters, digits and single hyphens between them"),
	"reciters_slug_unique":             httperr.New(http.StatusConflict, "slug_taken", "this slug is in use, and lasts"),
	"reciters_name":                    errNameOrNone,
	"reciters_riwayah":                 httperr.InvalidAs("riwayah_not_supported", "riwayah", "only hafs: another reading has other words than our text"),
	"reciters_language_id_fkey":        httperr.Invalid("language_id", "there is no such Language"),
	"reciters_arabic_has_no_edition":   httperr.Invalid("edition_id", "Arabic is recited from the Quran itself, and has no Edition"),
	"reciters_need_an_edition":         httperr.Invalid("edition_id", "a translation is read from an Edition: say from which"),
	"reciters_edition_of_the_language": httperr.Invalid("edition_id", "this Edition is in another Language"),
	"reciters_of_arabic":               httperr.Invalid("style", "Arabic needs its style and its riwayah, and nothing about added words, notes and the Bismillah"),
	"reciters_of_arabic_are_men":       httperr.InvalidAs("not_read_by_a_man", "read_by_a_man", "Arabic is recited by men here: confirm that this voice is one"),
	"reciters_of_translations":         httperr.Invalid("reads_added", "a translation needs an answer for added words, notes and the Bismillah, and has no style, riwayah or read_by_a_man"),
	"reciters_commissioned_are_named":  httperr.Invalid("name", "whoever was recorded for us is named"),
	"reciters_reading_is_fixed":        httperr.New(http.StatusConflict, "reading_is_fixed", "a Surah of this Reciter was published, so what is read cannot change: make another Reciter"),

	"audio_uploads_are_passages": errNoPassage,

	"voice_confirmations_confirmed_by":            httperr.Invalid("confirmed_by", "a name is needed"),
	"voice_confirmations_document_name":           httperr.Invalid("document_name", "a name is needed"),
	"voice_confirmations_takes":                   httperr.Invalid("takes", "samples of the raw takes are needed for what was recorded for us, and for nothing else"),
	"voice_confirmations_withdrawal_has_a_reason": httperr.Invalid("reason", "a reason is needed"),

	"listening_checks_listened_by":             httperr.Invalid("listened_by", "a name is needed"),
	"listening_checks_by_another":              httperr.Invalid("is_not_the_narrator", "only somebody else than the narrator can check"),
	"listening_checks_whole":                   httperr.Invalid("listened_to_all", "only a Surah that was listened to as a whole is checked"),
	"listening_checks_withdrawal_has_a_reason": httperr.Invalid("reason", "a reason is needed"),
}
