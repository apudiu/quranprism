package bookmark

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/text/unicode/norm"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// Nobody honest reaches these: the Quran has 6,236 Ayahs. They keep a script from filling the
// database.
const (
	maxBookmarks  = 10_000
	maxCategories = 200
	maxNoteBytes  = 2048 // BM-4
	maxNameLen    = 60   // BM-8
)

// Service holds the rules. The owner is an argument of every method and comes from the token,
// never from the request.
type Service struct {
	q    *sqlcdb.Queries
	pool *pgxpool.Pool
}

// NewService is the fx constructor.
func NewService(q *sqlcdb.Queries, pool *pgxpool.Pool) *Service { return &Service{q: q, pool: pool} }

// asOwner runs one change of somebody's things at a time. Without the lock, two requests could
// both see room for one more, or a category could vanish while a bookmark is tagged with it.
func (s *Service) asOwner(ctx context.Context, owner uuid.UUID, fn func(q *sqlcdb.Queries) error) error {
	return db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		if _, err := q.LockUser(ctx, owner); db.IsNoRows(err) {
			return httperr.Unauthorized()
		} else if err != nil {
			return fmt.Errorf("bookmark: lock owner: %w", err)
		}
		return fn(q)
	})
}

// Create puts one more bookmark on an Ayah, also where there is one already (BM-3).
func (s *Service) Create(ctx context.Context, owner uuid.UUID, in CreateBookmarkRequest) (*Bookmark, error) {
	note, err := checkNote(in.NoteMD)
	if err != nil {
		return nil, err
	}
	var out *Bookmark
	err = s.asOwner(ctx, owner, func(q *sqlcdb.Queries) error {
		n, err := q.CountBookmarks(ctx, owner)
		if err != nil {
			return fmt.Errorf("bookmark: count: %w", err)
		}
		if n >= maxBookmarks {
			return errTooMany
		}
		id, err := q.CreateBookmark(ctx, sqlcdb.CreateBookmarkParams{UserID: owner, Surah: in.Surah, Ayah: in.Ayah, NoteMd: note})
		if db.IsNoRows(err) {
			return errUnknownAyah
		}
		if err != nil {
			return fmt.Errorf("bookmark: create: %w", err)
		}
		if err := tag(ctx, q, owner, id, in.CategoryIDs); err != nil {
			return err
		}
		out, err = get(ctx, q, owner, id)
		return err
	})
	return out, err
}

// Update changes the note, the categories, or both. The Ayah stays: a mark on another one is
// another bookmark.
func (s *Service) Update(ctx context.Context, owner, id uuid.UUID, in UpdateBookmarkRequest) (*Bookmark, error) {
	p := sqlcdb.UpdateBookmarkParams{ID: id, UserID: owner, SetNote: in.NoteMD != nil}
	if in.NoteMD != nil {
		var err error
		if p.NoteMd, err = checkNote(*in.NoteMD); err != nil {
			return nil, err
		}
	}
	var out *Bookmark
	err := s.asOwner(ctx, owner, func(q *sqlcdb.Queries) error {
		if in.NoteMD != nil || in.CategoryIDs != nil {
			n, err := q.UpdateBookmark(ctx, p)
			if err != nil {
				return fmt.Errorf("bookmark: update: %w", err)
			}
			if n == 0 {
				return errNotFound
			}
		}
		if in.CategoryIDs != nil {
			if err := q.UnlinkBookmarkCategories(ctx, sqlcdb.UnlinkBookmarkCategoriesParams{BookmarkID: id, UserID: owner}); err != nil {
				return fmt.Errorf("bookmark: untag: %w", err)
			}
			if err := tag(ctx, q, owner, id, *in.CategoryIDs); err != nil {
				return err
			}
		}
		var err error
		out, err = get(ctx, q, owner, id)
		return err
	})
	return out, err
}

// tag refuses a category that is somebody else's, or nobody's, with one and the same answer.
func tag(ctx context.Context, q *sqlcdb.Queries, owner, id uuid.UUID, categories []uuid.UUID) error {
	categories = slices.Clone(categories)
	slices.SortFunc(categories, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	categories = slices.Compact(categories)
	if len(categories) == 0 {
		return nil
	}
	n, err := q.LinkBookmarkCategories(ctx, sqlcdb.LinkBookmarkCategoriesParams{BookmarkID: id, UserID: owner, CategoryIds: categories})
	if err != nil {
		return fmt.Errorf("bookmark: tag: %w", err)
	}
	if n != int64(len(categories)) {
		return errUnknownCategory
	}
	return nil
}

func get(ctx context.Context, q *sqlcdb.Queries, owner, id uuid.UUID) (*Bookmark, error) {
	row, err := q.GetBookmark(ctx, sqlcdb.GetBookmarkParams{ID: id, UserID: owner})
	if db.IsNoRows(err) {
		return nil, errNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("bookmark: get: %w", err)
	}
	b := bookmarkOf(sqlcdb.ListBookmarksRow(row))
	return &b, nil
}

// Get is one bookmark of the caller.
func (s *Service) Get(ctx context.Context, owner, id uuid.UUID) (*Bookmark, error) {
	return get(ctx, s.q, owner, id)
}

// Delete cannot be taken back.
func (s *Service) Delete(ctx context.Context, owner, id uuid.UUID) error {
	n, err := s.q.DeleteBookmark(ctx, sqlcdb.DeleteBookmarkParams{ID: id, UserID: owner})
	if err != nil {
		return fmt.Errorf("bookmark: delete: %w", err)
	}
	if n == 0 {
		return errNotFound
	}
	return nil
}

// Filter narrows a list. What is zero lets everything through.
type Filter struct {
	Category    *uuid.UUID // nil: whatever the category
	Surah, Ayah int16
}

// List is one page, newest first (BM-12 to BM-14).
func (s *Service) List(ctx context.Context, owner uuid.UUID, f Filter, page pagination.CursorQuery) (*pagination.CursorPage[Bookmark], error) {
	if f.Ayah != 0 && f.Surah == 0 {
		return nil, errAyahWithoutSurah
	}
	from, err := page.From()
	if err != nil {
		return nil, err
	}
	p := sqlcdb.ListBookmarksParams{
		UserID: owner, MaxRows: int32(page.Limit) + 1,
	}
	if f.Category != nil {
		p.CategoryID = pgtype.UUID{Bytes: *f.Category, Valid: true}
	}
	if f.Surah != 0 {
		p.Surah = &f.Surah
	}
	if f.Ayah != 0 {
		p.Ayah = &f.Ayah
	}
	if from != nil {
		p.Before, p.BeforeID = pgtype.Timestamptz{Time: from.At, Valid: true}, pgtype.UUID{Bytes: from.ID, Valid: true}
	}
	rows, err := s.q.ListBookmarks(ctx, p)
	if err != nil {
		return nil, fmt.Errorf("bookmark: list: %w", err)
	}
	items := make([]Bookmark, len(rows))
	for i, r := range rows {
		items[i] = bookmarkOf(r)
	}
	out := pagination.Cut(page.Limit, items, func(b Bookmark) pagination.Cursor {
		return pagination.Cursor{At: b.CreatedAt, ID: b.ID}
	})
	return &out, nil
}

// Ayahs says which Ayahs of a Surah have bookmarks of the caller.
func (s *Service) Ayahs(ctx context.Context, owner uuid.UUID, surah int16) (*BookmarkedAyahs, error) {
	rows, err := s.q.ListBookmarkedAyahs(ctx, sqlcdb.ListBookmarkedAyahsParams{UserID: owner, SurahID: surah})
	if err != nil {
		return nil, fmt.Errorf("bookmark: list ayahs: %w", err)
	}
	items := make([]BookmarkedAyah, len(rows))
	for i, r := range rows {
		items[i] = BookmarkedAyah{Ayah: r.AyahNumber, Count: r.N}
	}
	return &BookmarkedAyahs{Items: items}, nil
}

// Categories are all of the caller, by name.
func (s *Service) Categories(ctx context.Context, owner uuid.UUID) (*BookmarkCategories, error) {
	rows, err := s.q.ListBookmarkCategories(ctx, owner)
	if err != nil {
		return nil, fmt.Errorf("bookmark: list categories: %w", err)
	}
	items := make([]BookmarkCategory, len(rows))
	for i, r := range rows {
		items[i] = BookmarkCategory(r)
	}
	return &BookmarkCategories{Items: items}, nil
}

// CreateCategory adds one with a name that the caller does not use yet (BM-8).
func (s *Service) CreateCategory(ctx context.Context, owner uuid.UUID, name string) (*BookmarkCategory, error) {
	name, err := cleanName(name)
	if err != nil {
		return nil, err
	}
	var out BookmarkCategory
	err = s.asOwner(ctx, owner, func(q *sqlcdb.Queries) error {
		existing, err := q.ListBookmarkCategories(ctx, owner)
		if err != nil {
			return fmt.Errorf("bookmark: count categories: %w", err)
		}
		if len(existing) >= maxCategories {
			return errTooManyNames
		}
		row, err := q.CreateBookmarkCategory(ctx, sqlcdb.CreateBookmarkCategoryParams{UserID: owner, Name: name})
		if db.IsNoRows(err) {
			return errNameTaken
		}
		if err != nil {
			return fmt.Errorf("bookmark: create category: %w", err)
		}
		out = BookmarkCategory(row)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// RenameCategory may also change only the case of a name.
func (s *Service) RenameCategory(ctx context.Context, owner, id uuid.UUID, name string) (*BookmarkCategory, error) {
	name, err := cleanName(name)
	if err != nil {
		return nil, err
	}
	var out BookmarkCategory
	err = s.asOwner(ctx, owner, func(q *sqlcdb.Queries) error {
		// Asked before: the error of a unique index would write the name into the log of the database.
		taken, err := q.BookmarkCategoryNameTaken(ctx, sqlcdb.BookmarkCategoryNameTakenParams{UserID: owner, ExceptID: id, Name: name})
		if err != nil {
			return fmt.Errorf("bookmark: look for name: %w", err)
		}
		if taken {
			return errNameTaken
		}
		row, err := q.RenameBookmarkCategory(ctx, sqlcdb.RenameBookmarkCategoryParams{ID: id, UserID: owner, Name: name})
		if db.IsNoRows(err) {
			return errCategoryNotFound
		}
		if err != nil {
			return fmt.Errorf("bookmark: rename category: %w", err)
		}
		out = BookmarkCategory(row)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// DeleteCategory leaves the bookmarks (BM-11).
func (s *Service) DeleteCategory(ctx context.Context, owner, id uuid.UUID) error {
	return s.asOwner(ctx, owner, func(q *sqlcdb.Queries) error {
		n, err := q.DeleteBookmarkCategory(ctx, sqlcdb.DeleteBookmarkCategoryParams{ID: id, UserID: owner})
		if err != nil {
			return fmt.Errorf("bookmark: delete category: %w", err)
		}
		if n == 0 {
			return errCategoryNotFound
		}
		return nil
	})
}

func bookmarkOf(r sqlcdb.ListBookmarksRow) Bookmark {
	return Bookmark{
		ID: r.ID, Surah: r.SurahID, Ayah: r.AyahNumber, NoteMD: r.NoteMd, CategoryIDs: r.CategoryIds,
		CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

// checkNote changes nothing about the text. Nil stands for no note.
func checkNote(note string) (*string, error) {
	switch {
	case note == "":
		return nil, nil
	case len(note) > maxNoteBytes:
		return nil, errNoteTooLong
	}
	return &note, nil
}

// cleanName brings the two ways of writing an accent to one, or a name could be there twice
// and look the same.
func cleanName(s string) (string, error) {
	s = norm.NFC.String(strings.TrimSpace(s))
	switch {
	case s == "":
		return "", httperr.Invalid("name", "a name is needed")
	case utf8.RuneCountInString(s) > maxNameLen:
		return "", httperr.Invalid("name", fmt.Sprintf("a name has at most %d characters", maxNameLen))
	case strings.ContainsFunc(s, unicode.IsControl):
		return "", httperr.Invalid("name", "a name is one line of text")
	}
	return s, nil
}
