package bookmark

import (
	"time"

	"github.com/google/uuid"
)

// Bookmark is one mark on one Ayah.
type Bookmark struct {
	ID          uuid.UUID   `json:"id" format:"uuid"`
	Surah       int16       `json:"surah"`
	Ayah        int16       `json:"ayah"`
	NoteMD      *string     `json:"note_md,omitempty" doc:"Markdown as it was typed, never HTML. Not to be trusted: whoever shows it renders it without scripts, frames and event handlers (BM-15). Absent when there is none."`
	CategoryIDs []uuid.UUID `json:"category_ids" format:"uuid"`
	CreatedAt   time.Time   `json:"created_at"`
	UpdatedAt   time.Time   `json:"updated_at"`
}

// CreateBookmarkRequest is the body of POST /v1/me/bookmarks.
type CreateBookmarkRequest struct {
	Surah       int16       `json:"surah" minimum:"1" maximum:"114"`
	Ayah        int16       `json:"ayah" minimum:"1" maximum:"286"`
	NoteMD      string      `json:"note_md,omitempty" maxLength:"2048" doc:"Markdown, at most 2048 bytes of UTF-8. An Arabic letter has two."`
	CategoryIDs []uuid.UUID `json:"category_ids,omitempty" format:"uuid" maxItems:"50"`
}

// UpdateBookmarkRequest is the body of PATCH /v1/me/bookmarks/{id}. What is absent stays.
type UpdateBookmarkRequest struct {
	NoteMD      *string      `json:"note_md,omitempty" maxLength:"2048" doc:"At most 2048 bytes of UTF-8. An empty text removes the note."`
	CategoryIDs *[]uuid.UUID `json:"category_ids,omitempty" format:"uuid" maxItems:"50" doc:"All categories it has from now on."`
}

// BookmarkCategory is a word somebody sorts their bookmarks by.
type BookmarkCategory struct {
	ID        uuid.UUID `json:"id" format:"uuid"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
}

// BookmarkCategoryRequest makes or renames one.
type BookmarkCategoryRequest struct {
	Name string `json:"name" minLength:"1" doc:"At most 60 characters. Upper and lower case count as the same name."`
}

// BookmarkCategories are all of one person. There are few enough for one answer.
type BookmarkCategories struct {
	Items []BookmarkCategory `json:"items"`
}

// BookmarkedAyah is an Ayah with bookmarks on it.
type BookmarkedAyah struct {
	Ayah  int16 `json:"ayah"`
	Count int64 `json:"count" doc:"How many bookmarks the caller has on it."`
}

// BookmarkedAyahs are those of one Surah.
type BookmarkedAyahs struct {
	Items []BookmarkedAyah `json:"items"`
}
