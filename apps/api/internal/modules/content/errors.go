package content

import (
	"net/http"
	"time"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

var (
	errSurahNotFound = httperr.New(http.StatusNotFound, "surah_not_found", "there are 114 Surahs, and this is none of them")
	errAyahNotFound  = httperr.New(http.StatusNotFound, "ayah_not_found", "this Surah has no such Ayah")

	// Rather no text than a wrong one (CMP-6).
	errNotServed = &httperr.E{
		Status: http.StatusServiceUnavailable, Code: "content_check_failed",
		Message:    "the text of the Quran is not shown until its check has passed",
		RetryAfter: 5 * time.Minute,
	}
)
