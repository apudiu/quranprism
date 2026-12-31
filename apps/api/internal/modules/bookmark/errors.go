package bookmark

import (
	"net/http"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// Somebody else's bookmark or category gets the same answer as one that does not exist.
var (
	errNotFound         = httperr.New(http.StatusNotFound, "bookmark_not_found", "you have no such bookmark")
	errCategoryNotFound = httperr.New(http.StatusNotFound, "bookmark_category_not_found", "you have no such category")
	errUnknownCategory  = httperr.InvalidAs("bookmark_category_unknown", "category_ids", "you have no such category")

	errUnknownAyah  = httperr.InvalidAs("ayah_unknown", "ayah", "this Surah has no such Ayah")
	errNoteTooLong  = httperr.InvalidAs("note_too_long", "note_md", "a note has at most 2048 bytes")
	errNameTaken    = httperr.New(http.StatusConflict, "bookmark_category_name_taken", "you have a category of that name already")
	errTooMany      = httperr.New(http.StatusConflict, "too_many_bookmarks", "nobody can have more than 10000 bookmarks")
	errTooManyNames = httperr.New(http.StatusConflict, "too_many_bookmark_categories", "nobody can have more than 200 categories")

	errAyahWithoutSurah = &httperr.E{
		Status: http.StatusUnprocessableEntity, Code: "validation_failed",
		Message: "an Ayah needs its Surah", Field: "query.surah",
	}
)
