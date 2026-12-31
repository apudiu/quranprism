package catalog

import (
	"context"
	"io"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/modules/audit"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Handler owns the part of /v1/admin that is about the catalog.
type Handler struct {
	svc   *Service
	guard *httpmw.Guard
}

// NewHandler is the fx constructor.
func NewHandler(svc *Service, guard *httpmw.Guard) *Handler {
	return &Handler{svc: svc, guard: guard}
}

var _ router.Registrar = (*Handler)(nil)

// IDInput is exported because Huma does not look into embedded types that are not.
type IDInput struct {
	ID uuid.UUID `path:"id" format:"uuid"`
}

type output[T any] struct {
	CacheControl string `header:"Cache-Control"`
	Body         T
}

type body[T any] struct{ Body T }

type bodyOf[T any] struct {
	IDInput
	Body T
}

// reads is a handler that changes nothing.
func reads[I, O any](fn func(context.Context, *I) (O, error)) func(context.Context, *I) (*output[O], error) {
	return func(ctx context.Context, in *I) (*output[O], error) {
		out, err := fn(ctx, in)
		if err != nil {
			return nil, err
		}
		return &output[O]{CacheControl: "private, no-store", Body: out}, nil
	}
}

// writes is a handler that also says who is asking, for the audit log.
func writes[I, O any](fn func(context.Context, audit.Actor, *I) (O, error)) func(context.Context, *I) (*output[O], error) {
	return reads(func(ctx context.Context, in *I) (O, error) {
		who, err := audit.ActorFrom(ctx)
		if err != nil {
			var none O
			return none, err
		}
		return fn(ctx, who, in)
	})
}

// byID is a read or a write that needs nothing but the id.
func byID[O any](fn func(context.Context, uuid.UUID) (O, error)) func(context.Context, *IDInput) (*output[O], error) {
	return reads(func(ctx context.Context, in *IDInput) (O, error) { return fn(ctx, in.ID) })
}

func changesByID[O any](fn func(context.Context, audit.Actor, uuid.UUID) (O, error)) func(context.Context, *IDInput) (*output[O], error) {
	return writes(func(ctx context.Context, who audit.Actor, in *IDInput) (O, error) { return fn(ctx, who, in.ID) })
}

func creates[B, O any](fn func(context.Context, audit.Actor, B) (O, error)) func(context.Context, *body[B]) (*output[O], error) {
	return writes(func(ctx context.Context, who audit.Actor, in *body[B]) (O, error) { return fn(ctx, who, in.Body) })
}

func changesWith[B, O any](fn func(context.Context, audit.Actor, uuid.UUID, B) (O, error)) func(context.Context, *bodyOf[B]) (*output[O], error) {
	return writes(func(ctx context.Context, who audit.Actor, in *bodyOf[B]) (O, error) {
		return fn(ctx, who, in.ID, in.Body)
	})
}

func because[O any](fn func(context.Context, audit.Actor, uuid.UUID, string) (O, error)) func(context.Context, *bodyOf[ReasonRequest]) (*output[O], error) {
	return writes(func(ctx context.Context, who audit.Actor, in *bodyOf[ReasonRequest]) (O, error) {
		return fn(ctx, who, in.ID, in.Body.Reason)
	})
}

func pageOf[T any](q pagination.Query, items []T, total int64, err error) (pagination.Page[T], error) {
	return pagination.Of(q, items, total), err
}

type (
	languagesInput struct {
		pagination.Query
		LanguageFilter
	}
	sourcesInput struct {
		pagination.Query
		SourceFilter
	}
	recordsInput struct {
		pagination.Query
		PermissionRecordFilter
	}
	translatorsInput struct {
		pagination.Query
		TranslatorFilter
	}
	editionsInput struct {
		pagination.Query
		EditionFilter
	}
	textVersionsInput struct {
		pagination.Query
		TextVersionFilter
	}
	textFindingsInput struct {
		IDInput
		pagination.Query
		TextFindingFilter
	}
	surahInput struct {
		IDInput
		Surah int16 `query:"surah" required:"true" minimum:"1" maximum:"114"`
	}
	compareSurahInput struct {
		IDInput
		Surah int16 `path:"surah" minimum:"1" maximum:"114"`
		Body  CompareSurahRequest
	}
	comparedWith struct {
		IDInput
		Before uuid.UUID `query:"before" required:"true" format:"uuid" doc:"The version to compare with, of the same Edition."`
	}
	textChangesInput struct {
		IDInput
		pagination.Query
		ChangeFilter
		Before uuid.UUID `query:"before" required:"true" format:"uuid" doc:"The version to compare with, of the same Edition."`
	}
	textInput struct {
		FileInput
		TextImport
	}
	blocksInput struct {
		pagination.Query
		CountryBlockFilter
	}
)

// uploaded says that the body of an operation is a file.
func uploaded(op huma.Operation) huma.Operation {
	op.RequestBody = &huma.RequestBody{Required: true, Content: map[string]*huma.MediaType{
		"application/octet-stream": {Schema: &huma.Schema{Type: huma.TypeString, Format: "binary"}},
	}}
	return op
}

// FileInput only keeps the body, which the handler reads as a stream: Huma would hold
// it in memory.
type FileInput struct {
	IDInput
	stream io.Reader
}

// Resolve satisfies huma.Resolver.
func (in *FileInput) Resolve(ctx huma.Context) []error {
	in.stream = ctx.BodyReader()
	return nil
}

// Register satisfies router.Registrar.
func (h *Handler) Register(api huma.API) {
	s := h.svc
	op := func(permission, id, method, path, summary string, status int) huma.Operation {
		return h.guard.Permission(permission, huma.Operation{
			OperationID: id, Method: method, Path: "/v1/admin" + path,
			Summary: summary, Tags: []string{"catalog"}, DefaultStatus: status,
		})
	}
	const (
		get, post, patch, del = http.MethodGet, http.MethodPost, http.MethodPatch, http.MethodDelete
		ok, created           = http.StatusOK, http.StatusCreated
	)

	huma.Register(api, op("language:view", "list-languages", get, "/languages", "List Languages", ok),
		reads(func(ctx context.Context, in *languagesInput) (pagination.Page[LanguageView], error) {
			items, total, err := s.Languages(ctx, in.Query, in.LanguageFilter)
			return pageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("language:create", "create-language", post, "/languages", "Add a Language", created), creates(s.CreateLanguage))
	huma.Register(api, op("language:update", "update-language", patch, "/languages/{id}", "Change a Language", ok), changesWith(s.UpdateLanguage))
	huma.Register(api, op("language:disable", "disable-language", post, "/languages/{id}/disable",
		"Take a Language out of lists and new choices", ok), changesByID(switched(s.SetLanguageDisabled, true)))
	huma.Register(api, op("language:disable", "enable-language", post, "/languages/{id}/enable",
		"Put a Language back", ok), changesByID(switched(s.SetLanguageDisabled, false)))

	huma.Register(api, op("source:view", "list-sources", get, "/sources", "List Sources", ok),
		reads(func(ctx context.Context, in *sourcesInput) (pagination.Page[SourceView], error) {
			items, total, err := s.Sources(ctx, in.Query, in.SourceFilter)
			return pageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("source:view", "get-source", get, "/sources/{id}", "One Source", ok), byID(s.Source))
	huma.Register(api, op("source:create", "create-source", post, "/sources", "Propose a Source", created), creates(s.CreateSource))
	huma.Register(api, op("source:update", "update-source", patch, "/sources/{id}", "Change what is said about a Source", ok), changesWith(s.UpdateSource))
	huma.Register(api, op("source:update", "approve-source", post, "/sources/{id}/approve", "Approve a Source", ok), changesWith(s.ApproveSource))
	huma.Register(api, op("source:update", "refuse-source", post, "/sources/{id}/refuse", "Refuse a Source", ok), because(s.RefuseSource))
	huma.Register(api, op("source:update", "withdraw-source", post, "/sources/{id}/withdraw",
		"Take everything of a Source out at once", ok), because(s.WithdrawSource))
	huma.Register(api, op("source:purge", "show-source-purge", get, "/sources/{id}/purge",
		"What a purge would delete", ok), byID(s.ShowPurge))
	huma.Register(api, op("source:purge", "purge-source", post, "/sources/{id}/purge",
		"Delete the texts and recordings of a Source for good", ok),
		changesWith(func(ctx context.Context, who audit.Actor, id uuid.UUID, in PurgeSourceRequest) (SourceView, error) {
			return s.PurgeSource(ctx, who, id, in.Slug)
		}))

	huma.Register(api, h.guard.Uploads(uploaded(op("source:update", "upload-permission-document", post, "/sources/{id}/permission-documents",
		"Upload the document of a permission: a PDF, a picture or a mail", created))), reads(func(ctx context.Context, in *FileInput) (PermissionDocument, error) {
		return s.ReceiveDocument(ctx, in.ID, in.stream)
	}))
	huma.Register(api, op("source:view", "list-permission-records", get, "/permission-records", "List permission records", ok),
		reads(func(ctx context.Context, in *recordsInput) (pagination.Page[PermissionRecordView], error) {
			items, total, err := s.PermissionRecords(ctx, in.Query, in.PermissionRecordFilter)
			return pageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("source:view", "get-permission-record", get, "/permission-records/{id}", "One permission record", ok), byID(s.PermissionRecord))
	huma.Register(api, op("source:update", "create-permission-record", post, "/sources/{id}/permission-records",
		"Write down a permission, or a change of one", created), changesWith(s.CreatePermissionRecord))
	huma.Register(api, op("source:update", "withdraw-permission-record", post, "/permission-records/{id}/withdraw",
		"End a permission at once", ok), because(s.WithdrawPermissionRecord))
	huma.Register(api, op("source:update", "get-permission-document", get, "/permission-records/{id}/document",
		"An address of the document, for five minutes", ok), byID(s.DocumentOf))

	huma.Register(api, op("translator:view", "list-translators", get, "/translators", "List Translators", ok),
		reads(func(ctx context.Context, in *translatorsInput) (pagination.Page[TranslatorView], error) {
			items, total, err := s.Translators(ctx, in.Query, in.TranslatorFilter)
			return pageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("translator:view", "get-translator", get, "/translators/{id}", "One Translator", ok), byID(s.Translator))
	huma.Register(api, op("translator:create", "create-translator", post, "/translators", "Add a Translator", created), creates(s.CreateTranslator))
	huma.Register(api, op("translator:update", "update-translator", patch, "/translators/{id}", "Change a Translator", ok), changesWith(s.UpdateTranslator))
	huma.Register(api, op("translator:disable", "disable-translator", post, "/translators/{id}/disable",
		"Take everything of a Translator out", ok), changesByID(switched(s.SetTranslatorDisabled, true)))
	huma.Register(api, op("translator:disable", "enable-translator", post, "/translators/{id}/enable",
		"Put a Translator back", ok), changesByID(switched(s.SetTranslatorDisabled, false)))

	huma.Register(api, op("translator:view", "list-editions", get, "/editions", "List Editions", ok),
		reads(func(ctx context.Context, in *editionsInput) (pagination.Page[EditionView], error) {
			items, total, err := s.Editions(ctx, in.Query, in.EditionFilter)
			return pageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("translator:view", "get-edition", get, "/editions/{id}", "One Edition", ok), byID(s.Edition))
	huma.Register(api, op("translator:create", "create-edition", post, "/editions", "Add an Edition, as a draft", created), creates(s.CreateEdition))
	huma.Register(api, op("translator:update", "update-edition", patch, "/editions/{id}", "Change what is said about an Edition", ok), changesWith(s.UpdateEdition))
	huma.Register(api, op("edition:publish", "publish-edition", post, "/editions/{id}/publish",
		"Publish an Edition, or learn all that is missing", ok), changesByID(s.PublishEdition))
	huma.Register(api, op("edition:publish", "show-edition-in-demo", post, "/editions/{id}/demo",
		"Show a draft in the demo installation", ok), changesByID(s.DemoEdition))
	huma.Register(api, op("translator:disable", "disable-edition", post, "/editions/{id}/disable", "Take an Edition out at once", ok), changesByID(s.DisableEdition))
	huma.Register(api, op("translator:disable", "enable-edition", post, "/editions/{id}/enable",
		"Make a disabled Edition a draft again", ok), changesByID(s.EnableEdition))

	h.registerTexts(api, op)

	huma.Register(api, op("source:view", "list-country-blocks", get, "/country-blocks", "List what is blocked where", ok),
		reads(func(ctx context.Context, in *blocksInput) (pagination.Page[CountryBlockView], error) {
			items, total, err := s.CountryBlocks(ctx, in.Query, in.CountryBlockFilter)
			return pageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("source:update", "create-country-block", post, "/country-blocks",
		"Keep a Source or an Edition out of a country", created), creates(s.BlockCountry))
	huma.Register(api, op("source:update", "delete-country-block", del, "/country-blocks/{id}", "Lift a block", http.StatusNoContent),
		func(ctx context.Context, in *IDInput) (*struct{}, error) {
			who, err := audit.ActorFrom(ctx)
			if err != nil {
				return nil, err
			}
			return nil, s.UnblockCountry(ctx, who, in.ID)
		})
}

// registerTexts are the operations on the texts of the Editions.
func (h *Handler) registerTexts(api huma.API, op func(permission, id, method, path, summary string, status int) huma.Operation) {
	s := h.svc
	const get, post, ok = http.MethodGet, http.MethodPost, http.StatusOK

	huma.Register(api, h.guard.Uploads(uploaded(op("edition:import_text", "import-text", post, "/editions/{id}/text-versions",
		"Import the file of a publisher. A job reads it: ask for the text version until it is checking", ok))),
		writes(func(ctx context.Context, who audit.Actor, in *textInput) (ImportedText, error) {
			return s.ImportText(ctx, who, in.ID, in.TextImport, in.stream)
		}))
	huma.Register(api, h.guard.Uploads(uploaded(op("edition:import_text", "upload-text-mapping", post, "/editions/{id}/text-mappings",
		"Upload how an Edition counts its Ayahs, before its text", http.StatusCreated))),
		reads(func(ctx context.Context, in *FileInput) (TextMapping, error) {
			return s.ReceiveMapping(ctx, in.ID, in.stream)
		}))

	huma.Register(api, op("translator:view", "list-text-versions", get, "/text-versions", "List the texts of the Editions", ok),
		reads(func(ctx context.Context, in *textVersionsInput) (pagination.Page[TextVersionView], error) {
			items, total, err := s.TextVersions(ctx, in.Query, in.TextVersionFilter)
			return pageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("translator:view", "get-text-version", get, "/text-versions/{id}", "One text version, and how far its import is", ok), byID(s.TextVersion))
	huma.Register(api, op("edition:import_text", "get-text-file", get, "/text-versions/{id}/file",
		"An address of the file as it was received, for five minutes", ok), byID(s.OriginalOf))
	huma.Register(api, op("translator:view", "list-text-segments", get, "/text-versions/{id}/segments", "The text of one Surah, from the moment the file is read", ok),
		reads(func(ctx context.Context, in *surahInput) (SegmentList, error) {
			return s.Segments(ctx, in.ID, in.Surah)
		}))

	huma.Register(api, op("translator:view", "list-text-findings", get, "/text-versions/{id}/findings", "What the import check found", ok),
		reads(func(ctx context.Context, in *textFindingsInput) (pagination.Page[TextFindingView], error) {
			items, total, err := s.TextFindings(ctx, in.ID, in.Query, in.TextFindingFilter)
			return pageOf(in.Query, items, total, err)
		}))
	huma.Register(api, op("translator:view", "count-text-findings", get, "/text-versions/{id}/finding-counts",
		"How many findings there are of each kind", ok), byID(s.CountTextFindings))
	huma.Register(api, op("edition:import_text", "answer-text-finding", post, "/text-findings/{id}/answer", "Answer a finding", ok), changesWith(s.AnswerTextFinding))
	huma.Register(api, op("edition:import_text", "answer-alike-text-findings", post, "/text-versions/{id}/answers",
		"Answer all open findings of one pattern", ok), changesWith(s.AnswerAlikeTextFindings))
	huma.Register(api, op("edition:import_text", "complete-text-check", post, "/text-versions/{id}/complete",
		"End the questions and make the text from the answers", ok), changesByID(s.CompleteTextCheck))
	huma.Register(api, op("edition:import_text", "refuse-text-version", post, "/text-versions/{id}/refuse",
		"Refuse a text that is not used, so that its file can be imported anew", ok), because(s.RefuseText))

	huma.Register(api, op("translator:view", "list-surahs-of-text", get, "/text-versions/{id}/surahs",
		"How long each Surah is beside the Arabic, and which Ayahs a person has to compare with the publisher's own page", ok), byID(s.Surahs))
	huma.Register(api, op("edition:import_text", "compare-surah-of-text", post, "/text-versions/{id}/surahs/{surah}/comparison",
		"Say whether a Surah is the same as the publisher's. Without all 114 a text is not published", ok),
		writes(func(ctx context.Context, who audit.Actor, in *compareSurahInput) (TextVersionView, error) {
			return s.CompareSurah(ctx, who, in.ID, in.Surah, in.Body)
		}))

	huma.Register(api, op("edition:publish", "publish-text-version", post, "/text-versions/{id}/publish",
		"Publish a text, or learn all that is missing", ok), changesByID(s.PublishText))
	huma.Register(api, op("edition:publish", "withdraw-text-version", post, "/text-versions/{id}/withdraw",
		"Take a published text out at once", ok), because(s.WithdrawText))

	huma.Register(api, op("translator:view", "compare-text-versions", get, "/text-versions/{id}/comparison",
		"How many passages differ from another version, for each Surah", ok),
		reads(func(ctx context.Context, in *comparedWith) (TextComparison, error) {
			return s.CompareTexts(ctx, in.ID, in.Before)
		}))
	huma.Register(api, op("translator:view", "list-text-changes", get, "/text-versions/{id}/changes",
		"The passages that differ from another version", ok),
		reads(func(ctx context.Context, in *textChangesInput) (pagination.Page[TextChange], error) {
			items, total, err := s.TextChanges(ctx, in.ID, in.Before, in.Query, in.ChangeFilter)
			return pageOf(in.Query, items, total, err)
		}))
}

// switched fixes the answer of a method that disables or enables.
func switched[O any](fn func(context.Context, audit.Actor, uuid.UUID, bool) (O, error), disabled bool) func(context.Context, audit.Actor, uuid.UUID) (O, error) {
	return func(ctx context.Context, who audit.Actor, id uuid.UUID) (O, error) { return fn(ctx, who, id, disabled) }
}
