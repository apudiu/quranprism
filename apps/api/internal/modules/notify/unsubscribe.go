package notify

import (
	"bytes"
	"context"
	"fmt"
	"html/template"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/secret"
)

// UnsubscribePath is what emails link to and what mail programs post to (NOT-14, RFC 8058).
// It is on the address of the web app, which hands /v1 on to the API.
const UnsubscribePath = "/v1/notifications/unsubscribe"

// The token says one person and one type, and opens nothing else: no page tells whose it is.
// It may be used again, since a mail program and its owner can both follow it.

type unsubscribeInput struct {
	Token string `query:"token"`
}

type pageOutput struct {
	Status       int
	ContentType  string `header:"Content-Type"`
	CacheControl string `header:"Cache-Control"`
	Policy       string `header:"Content-Security-Policy"`
	Referrer     string `header:"Referrer-Policy"`
	Robots       string `header:"X-Robots-Tag"`
	Body         []byte
}

// showUnsubscribe changes nothing: scanners of mail servers open every link.
func (h *Handler) showUnsubscribe(ctx context.Context, in *unsubscribeInput) (*pageOutput, error) {
	return h.unsubscribe(ctx, in.Token, false)
}

func (h *Handler) doUnsubscribe(ctx context.Context, in *unsubscribeInput) (*pageOutput, error) {
	return h.unsubscribe(ctx, in.Token, true)
}

func (h *Handler) unsubscribe(ctx context.Context, token string, now bool) (*pageOutput, error) {
	link, err := h.svc.q.GetUnsubscribe(ctx, secret.Hash(token))
	if err != nil && !db.IsNoRows(err) {
		return nil, fmt.Errorf("notify: find unsubscribe: %w", err)
	}
	t, known := typeNamed(link.Type)
	if err != nil || !known {
		return gone()
	}
	language := link.UiLanguage
	w, ok := commonWords[language]
	if !ok {
		language = "en"
		w = commonWords[language]
	}
	kind := t.mail[language].kind
	if !now {
		return page(http.StatusOK, pageWords{Language: language, Title: w.ask, Kind: kind, Lines: []string{w.inbox}, Button: w.button})
	}
	there, err := h.svc.q.SetNotificationPreference(ctx, sqlcdb.SetNotificationPreferenceParams{UserID: link.UserID, Type: t.name})
	if err != nil {
		return nil, fmt.Errorf("notify: unsubscribe: %w", err)
	}
	if there == 0 {
		return gone()
	}
	return page(http.StatusOK, pageWords{Language: language, Title: w.done, Kind: kind, Lines: []string{w.again}})
}

// gone is in English: nobody knows whose link it was.
func gone() (*pageOutput, error) {
	w := commonWords["en"]
	return page(http.StatusNotFound, pageWords{Language: "en", Title: w.goneTitle, Lines: []string{w.gone}})
}

type pageWords struct {
	Language, Title, Kind string
	Lines                 []string
	Button                string
}

// Dir is for the template.
func (p pageWords) Dir() string { return mailer.Dir(p.Language) }

func page(status int, words pageWords) (*pageOutput, error) {
	var b bytes.Buffer
	if err := unsubscribeHTML.Execute(&b, words); err != nil {
		return nil, fmt.Errorf("notify: page: %w", err)
	}
	return &pageOutput{
		Status: status, ContentType: "text/html; charset=utf-8", CacheControl: "private, no-store",
		Policy:   "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
		Referrer: "no-referrer", Robots: "noindex", Body: b.Bytes(),
	}, nil
}

// The form posts to the address of the page, token included.
var unsubscribeHTML = template.Must(template.New("unsubscribe").Parse(`<!doctype html>
<html lang="{{.Language}}" dir="{{.Dir}}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{{.Title}} · QuranPrism</title>
<style>
:root{color-scheme:light dark}
body{margin:0;padding:24px 16px;background:light-dark(#fffdf8,#0f1f17);color:light-dark(#1b211a,#f4eddf);font:1rem/1.6 system-ui,sans-serif}
main{max-width:32rem;margin:0 auto;padding-top:16px;border-top:3px solid #a37828}
h1{font-size:1.5rem;line-height:1.3}
button{min-height:48px;padding:12px 20px;border:0;border-radius:6px;background:light-dark(#14452f,#dcb867);color:light-dark(#fffaf0,#1b211a);font:inherit;cursor:pointer}
:focus-visible{outline:3px solid #a37828;outline-offset:3px}
</style></head>
<body><main>
<h1>{{.Title}}</h1>
{{if .Kind}}<p><strong>{{.Kind}}</strong></p>
{{end}}{{range .Lines}}<p>{{.}}</p>
{{end}}{{if .Button}}<form method="post"><input type="hidden" name="List-Unsubscribe" value="One-Click"><button>{{.Button}}</button></form>
{{end}}</main></body>
</html>
`))

// htmlAnswers describes the pages, since Huma takes bytes for JSON.
func htmlAnswers() map[string]*huma.Response {
	content := map[string]*huma.MediaType{"text/html": {Schema: &huma.Schema{Type: huma.TypeString}}}
	return map[string]*huma.Response{
		"200": {Description: "A page in the language of the account", Content: content},
		"404": {Description: "A page: the link does not work any more", Content: content},
		// Too many requests, or an address that is not text.
		"default": {Description: "Error", Content: map[string]*huma.MediaType{
			"application/problem+json": {Schema: &huma.Schema{Ref: "#/components/schemas/Problem"}},
		}},
	}
}
