package bookmark

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

type personalData struct{ q *sqlcdb.Queries }

func newPersonalData(q *sqlcdb.Queries) personalData { return personalData{q} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "bookmarks", Column: "user_id", Fate: personal.Goes},
		{Table: "bookmark_categories", Column: "user_id", Fate: personal.Goes},
		{Table: "bookmark_category_link", Column: "user_id", Fate: personal.Goes},
	}
}

func (p personalData) Export(ctx context.Context, id uuid.UUID) (string, any, error) {
	const name = "bookmarks"
	bookmarks, err := p.q.ExportBookmarks(ctx, id)
	if err != nil {
		return name, nil, fmt.Errorf("bookmark: export: %w", err)
	}
	categories, err := p.q.ListBookmarkCategories(ctx, id)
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
