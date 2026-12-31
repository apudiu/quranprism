package content

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/transport/http/public"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// The text does not change, but a cache would keep a mistake for as long.
const maxAge = time.Hour

// Handler lets everybody read the text (CON-8). There is no operation that writes: it
// comes from the pinned files, and `qp content:ingest` alone puts it into the database.
type Handler struct{ svc *Service }

// NewHandler is the fx constructor.
func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

var _ router.Registrar = (*Handler)(nil)

// Register satisfies router.Registrar.
func (h *Handler) Register(api huma.API) {
	read := func(id, path, summary string) huma.Operation {
		return huma.Operation{OperationID: id, Method: http.MethodGet, Path: path, Summary: summary, Tags: []string{"content"}}
	}
	huma.Register(api, read("list-surahs", "/v1/surahs", "All 114 Surahs"), h.listSurahs)
	huma.Register(api, read("get-surah", "/v1/surahs/{surah}", "One Surah"), h.getSurah)
	huma.Register(api, read("list-ayahs", "/v1/surahs/{surah}/ayahs", "The Arabic text of a Surah"), h.listAyahs)
	huma.Register(api, read("get-ayah", "/v1/surahs/{surah}/ayahs/{ayah}", "One Ayah"), h.getAyah)
	huma.Register(api, read("list-juz", "/v1/juz", "The 30 Juz and where they begin and end"), h.listJuz)
}

type listSurahsInput struct {
	public.Query
	Lang user.UILanguage `query:"lang" default:"en" doc:"The language of the meanings."`
}

func (h *Handler) listSurahs(ctx context.Context, in *listSurahsInput) (*public.Answer[SurahList], error) {
	items, err := h.svc.Surahs(ctx, string(in.Lang))
	return answer(in.Query, SurahList{Items: items}, err)
}

type getSurahInput struct {
	public.Query
	Surah int16           `path:"surah"`
	Lang  user.UILanguage `query:"lang" default:"en" doc:"The language of the meaning."`
}

func (h *Handler) getSurah(ctx context.Context, in *getSurahInput) (*public.Answer[Surah], error) {
	surah, err := h.svc.Surah(ctx, in.Surah, string(in.Lang))
	return answer(in.Query, surah, err)
}

type listAyahsInput struct {
	public.Query
	Surah int16 `path:"surah"`
}

func (h *Handler) listAyahs(ctx context.Context, in *listAyahsInput) (*public.Answer[AyahList], error) {
	list, err := h.svc.Ayahs(ctx, in.Surah)
	return answer(in.Query, list, err)
}

type getAyahInput struct {
	public.Query
	Surah int16 `path:"surah"`
	Ayah  int16 `path:"ayah"`
}

func (h *Handler) getAyah(ctx context.Context, in *getAyahInput) (*public.Answer[Ayah], error) {
	ayah, err := h.svc.Ayah(ctx, in.Surah, in.Ayah)
	return answer(in.Query, ayah, err)
}

func (h *Handler) listJuz(ctx context.Context, in *struct{ public.Query }) (*public.Answer[JuzList], error) {
	items, err := h.svc.Juz(ctx)
	return answer(in.Query, JuzList{Items: items}, err)
}

func answer[T any](q public.Query, body T, err error) (*public.Answer[T], error) {
	if err != nil {
		return nil, err
	}
	return public.Of(q, maxAge, body)
}
