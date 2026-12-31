package privacy

import (
	"net/http"
	"time"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

var (
	errCopyRunning  = httperr.New(http.StatusConflict, "data_export_running", "a copy of your data is being made already")
	errNoCopy       = httperr.New(http.StatusNotFound, "data_export_not_found", "there is no copy of your data to fetch")
	errNoSuchPerson = httperr.New(http.StatusNotFound, "user_not_found", "user not found")
)

func copyTooSoon(left time.Duration) error {
	return httperr.TooManyRequests("data_export_too_soon", "you can ask for a copy of your data once in 24 hours", left)
}
