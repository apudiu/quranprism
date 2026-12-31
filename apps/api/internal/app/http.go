package app

import (
	"context"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// routerIn is the fx parameter object the router builder consumes. The
// value group `routes` is populated by every domain module: each one
// declares its handler implements router.Registrar and the fx graph
// collects them here.
type routerIn struct {
	fx.In

	Cfg        *config.Config
	Log        *slog.Logger
	Registrars []router.Registrar `group:"routes"`
}

// Huma builds its errors through package variables. They are replaced once, before
// anything can register a route.
func init() {
	huma.NewError = httperr.Of
	huma.NewErrorWithContext = func(_ huma.Context, status int, msg string, errs ...error) huma.StatusError {
		return httperr.Of(status, msg, errs...)
	}
	// Lists are never null; see pagination.Of.
	huma.DefaultArrayNullable = false
}

// NewRouter assembles the HTTP surface: the middleware every request passes, the
// health check, and the operations of all modules.
func NewRouter(in routerIn) *chi.Mux {
	r := chi.NewRouter()

	// The order matters: the request id first, so that every log line has it, and
	// the recoverer inside the logger, so that a panic is logged as a 500.
	r.Use(chimiddleware.RequestID)
	r.Use(httpmw.RecordClient(in.Cfg.HTTP.ClientIPHeader))
	r.Use(httpmw.Logger(in.Log))
	r.Use(httpmw.Recoverer(in.Log))
	r.Use(httpmw.CORS(in.Cfg.Origins()))
	r.Use(httpmw.HeadOfPublic)
	r.Use(httpmw.StorableText(in.Log))

	problem := func(status int, code, message string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			httperr.Write(w, r, in.Log, chimiddleware.GetReqID(r.Context()), httperr.New(status, code, message))
		}
	}
	r.NotFound(problem(http.StatusNotFound, "not_found", "there is nothing at this address"))
	r.MethodNotAllowed(problem(http.StatusMethodNotAllowed, "method_not_allowed", "this address does not support this method"))

	// The k8s probes ask here. It is no part of the API document.
	r.Get("/hc", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})

	newAPI(r, in)
	return r
}

// newAPI puts Huma on the router and lets every module register its operations.
func newAPI(r chi.Router, in routerIn) huma.API {
	cfg := huma.DefaultConfig("quranprism API", "1.0.0")
	cfg.CreateHooks = nil // they add a "$schema" to every body
	cfg.Components.SecuritySchemes = map[string]*huma.SecurityScheme{
		"bearer": {Type: "http", Scheme: "bearer", BearerFormat: "JWT"},
	}
	cfg.Transformers = append(cfg.Transformers, func(ctx huma.Context, _ string, v any) (any, error) {
		if p, ok := v.(*httperr.Problem); ok {
			p.Finish(ctx.Context(), in.Log.With("operation", ctx.Operation().OperationID), chimiddleware.GetReqID(ctx.Context()), ctx.SetHeader)
		}
		return v, nil
	})
	if in.Cfg.App.IsProduction() {
		// The document is still in the repository; it only is not served.
		cfg.OpenAPIPath, cfg.DocsPath, cfg.SchemasPath = "", "", ""
	}

	api := humachi.New(r, cfg)
	for _, reg := range in.Registrars {
		reg.Register(api)
	}
	return api
}

// NewHTTPServer wires the chi router into an *http.Server and binds its
// lifecycle to the fx graph. Listening starts in OnStart; OnStop runs a
// bounded-graceful Shutdown so in-flight requests get a chance to finish.
func NewHTTPServer(lc fx.Lifecycle, cfg *config.Config, log *slog.Logger, h *chi.Mux) *http.Server {
	srv := &http.Server{
		Handler:           h,
		ReadHeaderTimeout: 10 * time.Second,
	}

	lc.Append(fx.Hook{
		OnStart: func(ctx context.Context) error {
			addr := net.JoinHostPort("", strconv.Itoa(cfg.HTTP.Port))
			ln, err := net.Listen("tcp", addr)
			if err != nil {
				return fmt.Errorf("http: listen: %w", err)
			}
			log.Info("http listening", "addr", ln.Addr().String())
			go func() {
				if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
					log.Error("http: serve", "err", err)
				}
			}()
			return nil
		},
		OnStop: func(ctx context.Context) error {
			shutdownCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
			defer cancel()
			return srv.Shutdown(shutdownCtx)
		},
	})

	return srv
}
