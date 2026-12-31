package bookmark

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "bookmarks", Column: "user_id", Fate: personal.Goes},
		{Table: "bookmark_categories", Column: "user_id", Fate: personal.Goes},
		{Table: "bookmark_category_link", Column: "user_id", Fate: personal.Goes},
	}
}

func (personalData) Export(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) (string, any, error) {
	const name = "bookmarks"
	bookmarks := personal.Paged(func(limit, offset int32) ([]sqlcdb.ExportBookmarksRow, error) {
		rows, err := q.ExportBookmarks(ctx, sqlcdb.ExportBookmarksParams{UserID: id, MaxRows: limit, Skip: offset})
		if err != nil {
			return nil, fmt.Errorf("bookmark: export: %w", err)
		}
		return rows, nil
	})
	categories, err := q.ListBookmarkCategories(ctx, id)
	if err != nil {
		return name, nil, fmt.Errorf("bookmark: export categories: %w", err)
	}
	return name, map[string]any{"bookmarks": bookmarks, "categories": categories}, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	for _, erase := range []func(context.Context, uuid.UUID) error{
		tx.DeleteBookmarkLinksOfUser, tx.DeleteBookmarksOfUser, tx.DeleteBookmarkCategoriesOfUser,
	} {
		if err := erase(ctx, id); err != nil {
			return fmt.Errorf("bookmark: erase: %w", err)
		}
	}
	return nil
}
