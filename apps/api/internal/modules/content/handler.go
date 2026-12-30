package content

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/transport/http/public"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// The text does not change, but a cache that keeps it longer would also keep a mistake longer.
const maxAge = 24 * time.Hour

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
	rows, err := h.svc.surahs(ctx, string(in.Lang))
	if err != nil {
		return nil, err
	}
	out := SurahList{Items: make([]Surah, len(rows))}
	for i, r := range rows {
		out.Items[i] = surahOf(sqlcdb.GetSurahRow(r))
	}
	return public.Of(in.Query, maxAge, out)
}

type getSurahInput struct {
	public.Query
	Surah int16           `path:"surah"`
	Lang  user.UILanguage `query:"lang" default:"en" doc:"The language of the meaning."`
}

func (h *Handler) getSurah(ctx context.Context, in *getSurahInput) (*public.Answer[Surah], error) {
	row, err := h.svc.surah(ctx, in.Surah, string(in.Lang))
	if err != nil {
		return nil, err
	}
	return public.Of(in.Query, maxAge, surahOf(row))
}

type listAyahsInput struct {
	public.Query
	Surah int16 `path:"surah"`
}

func (h *Handler) listAyahs(ctx context.Context, in *listAyahsInput) (*public.Answer[AyahList], error) {
	surah, err := h.svc.surah(ctx, in.Surah, string(user.DefaultUILanguage))
	if err != nil {
		return nil, err
	}
	rows, err := h.svc.ayahs(ctx, in.Surah, nil)
	if err != nil {
		return nil, err
	}
	out := AyahList{Bismillah: surah.Bismillah, Items: make([]Ayah, len(rows)), Source: credit}
	for i, r := range rows {
		out.Items[i] = ayahOf(r)
	}
	return public.Of(in.Query, maxAge, out)
}

type getAyahInput struct {
	public.Query
	Surah int16 `path:"surah"`
	Ayah  int16 `path:"ayah"`
}

func (h *Handler) getAyah(ctx context.Context, in *getAyahInput) (*public.Answer[Ayah], error) {
	rows, err := h.svc.ayahs(ctx, in.Surah, &in.Ayah)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, errAyahNotFound
	}
	return public.Of(in.Query, maxAge, ayahOf(rows[0]))
}

func (h *Handler) listJuz(ctx context.Context, in *struct{ public.Query }) (*public.Answer[JuzList], error) {
	rows, err := h.svc.juz(ctx)
	if err != nil {
		return nil, err
	}
	out := JuzList{Items: make([]Juz, len(rows))}
	for i, r := range rows {
		out.Items[i] = Juz{
			Number: r.Juz, SurahFrom: r.SurahFrom, AyahFrom: r.AyahFrom, SurahTo: r.SurahTo, AyahTo: r.AyahTo, AyahCount: r.AyahCount,
		}
	}
	return public.Of(in.Query, maxAge, out)
}
