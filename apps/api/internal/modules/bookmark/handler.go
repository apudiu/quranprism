package bookmark

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Handler owns /v1/me/bookmarks and /v1/me/bookmark-categories.
type Handler struct {
	svc   *Service
	guard *httpmw.Guard
}

// NewHandler is the fx constructor.
func NewHandler(svc *Service, guard *httpmw.Guard) *Handler { return &Handler{svc: svc, guard: guard} }

var _ router.Registrar = (*Handler)(nil)

// Register satisfies router.Registrar. Saving needs a confirmed address (ACC-2), deleting does not.
func (h *Handler) Register(api huma.API) {
	const bookmarks, categories = "/v1/me/bookmarks", "/v1/me/bookmark-categories"
	tags := []string{"bookmarks"}
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "list-bookmarks", Method: http.MethodGet, Path: bookmarks,
		Summary: "The own bookmarks, newest first", Tags: tags,
	}), h.list)
	huma.Register(api, h.guard.Verified(huma.Operation{
		OperationID: "create-bookmark", Method: http.MethodPost, Path: bookmarks,
		Summary: "Put a bookmark on an Ayah", Tags: tags, DefaultStatus: http.StatusCreated,
	}), h.create)
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "list-bookmarked-ayahs", Method: http.MethodGet, Path: bookmarks + "/ayahs",
		Summary: "Which Ayahs of a Surah have own bookmarks", Tags: tags,
	}), h.ayahs)
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "get-bookmark", Method: http.MethodGet, Path: bookmarks + "/{id}",
		Summary: "One own bookmark", Tags: tags,
	}), h.get)
	huma.Register(api, h.guard.Verified(huma.Operation{
		OperationID: "update-bookmark", Method: http.MethodPatch, Path: bookmarks + "/{id}",
		Summary: "Change the note or the categories of a bookmark", Tags: tags,
	}), h.update)
	huma.Register(api, h.guard.Active(huma.Operation{
		OperationID: "delete-bookmark", Method: http.MethodDelete, Path: bookmarks + "/{id}",
		Summary: "Delete a bookmark with its note", Tags: tags,
	}), h.delete)

	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "list-bookmark-categories", Method: http.MethodGet, Path: categories,
		Summary: "All own categories, by name", Tags: tags,
	}), h.listCategories)
	huma.Register(api, h.guard.Verified(huma.Operation{
		OperationID: "create-bookmark-category", Method: http.MethodPost, Path: categories,
		Summary: "Add a category", Tags: tags, DefaultStatus: http.StatusCreated,
	}), h.createCategory)
	huma.Register(api, h.guard.Verified(huma.Operation{
		OperationID: "rename-bookmark-category", Method: http.MethodPatch, Path: categories + "/{id}",
		Summary: "Rename a category", Tags: tags,
	}), h.renameCategory)
	huma.Register(api, h.guard.Active(huma.Operation{
		OperationID: "delete-bookmark-category", Method: http.MethodDelete, Path: categories + "/{id}",
		Summary: "Delete a category and keep its bookmarks", Tags: tags,
	}), h.deleteCategory)
}

// BookmarkIDInput is exported because Huma does not look into embedded types that are not.
type BookmarkIDInput struct {
	ID uuid.UUID `path:"id" format:"uuid"`
}

type listInput struct {
	pagination.CursorQuery
	Category param.ID `query:"category" format:"uuid" doc:"Only bookmarks in this category."`
	Surah    int16     `query:"surah" minimum:"1" maximum:"114" doc:"Only bookmarks in this Surah."`
	Ayah     int16     `query:"ayah" minimum:"1" maximum:"286" doc:"Only bookmarks on this Ayah. Needs the Surah."`
}

type listOutput struct {
	Body pagination.CursorPage[Bookmark]
}

type bookmarkOutput struct{ Body Bookmark }

func (h *Handler) list(ctx context.Context, in *listInput) (*listOutput, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	page, err := h.svc.List(ctx, owner, Filter{Category: in.Category.Ptr(), Surah: in.Surah, Ayah: in.Ayah}, in.CursorQuery)
	if err != nil {
		return nil, err
	}
	return &listOutput{Body: *page}, nil
}

func bookmarkAnswer(b *Bookmark, err error) (*bookmarkOutput, error) {
	if err != nil {
		return nil, err
	}
	return &bookmarkOutput{Body: *b}, nil
}

type createInput struct{ Body CreateBookmarkRequest }

func (h *Handler) create(ctx context.Context, in *createInput) (*bookmarkOutput, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return bookmarkAnswer(h.svc.Create(ctx, owner, in.Body))
}

func (h *Handler) get(ctx context.Context, in *BookmarkIDInput) (*bookmarkOutput, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return bookmarkAnswer(h.svc.Get(ctx, owner, in.ID))
}

type updateInput struct {
	BookmarkIDInput
	Body UpdateBookmarkRequest
}

func (h *Handler) update(ctx context.Context, in *updateInput) (*bookmarkOutput, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return bookmarkAnswer(h.svc.Update(ctx, owner, in.ID, in.Body))
}

func (h *Handler) delete(ctx context.Context, in *BookmarkIDInput) (*struct{}, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.Delete(ctx, owner, in.ID)
}

// The Surah is in the query and not in the path: paths are logged with the address of who asks
// (PRV-16).
type ayahsInput struct {
	Surah int16 `query:"surah" required:"true" minimum:"1" maximum:"114"`
}

type ayahsOutput struct{ Body BookmarkedAyahs }

func (h *Handler) ayahs(ctx context.Context, in *ayahsInput) (*ayahsOutput, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.Ayahs(ctx, owner, in.Surah)
	if err != nil {
		return nil, err
	}
	return &ayahsOutput{Body: *out}, nil
}

type categoriesOutput struct{ Body BookmarkCategories }

func (h *Handler) listCategories(ctx context.Context, _ *struct{}) (*categoriesOutput, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.Categories(ctx, owner)
	if err != nil {
		return nil, err
	}
	return &categoriesOutput{Body: *out}, nil
}

type categoryOutput struct{ Body BookmarkCategory }

func categoryAnswer(c *BookmarkCategory, err error) (*categoryOutput, error) {
	if err != nil {
		return nil, err
	}
	return &categoryOutput{Body: *c}, nil
}

type createCategoryInput struct{ Body BookmarkCategoryRequest }

func (h *Handler) createCategory(ctx context.Context, in *createCategoryInput) (*categoryOutput, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return categoryAnswer(h.svc.CreateCategory(ctx, owner, in.Body.Name))
}

type renameCategoryInput struct {
	BookmarkIDInput
	Body BookmarkCategoryRequest
}

func (h *Handler) renameCategory(ctx context.Context, in *renameCategoryInput) (*categoryOutput, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return categoryAnswer(h.svc.RenameCategory(ctx, owner, in.ID, in.Body.Name))
}

func (h *Handler) deleteCategory(ctx context.Context, in *BookmarkIDInput) (*struct{}, error) {
	owner, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.DeleteCategory(ctx, owner, in.ID)
}
