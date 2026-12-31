package mailer

import (
	"bytes"
	"html/template"
	"strings"
	"unicode"
)

// Letter is a mail of ours: some lines, one thing to press or none, and small print. It becomes text
// and HTML with the same words. It loads nothing, so nobody learns when it is opened (PRV-15).
type Letter struct {
	Language string // a BCP 47 tag
	Subject  string
	Before   []string // paragraphs
	Button   Link     // may be absent
	After    []string
	Foot     []Link
}

// Link is words that lead somewhere.
type Link struct{ Words, URL string }

// greetings begin every letter. Drafts: docs/i18n-review.md.
var greetings = map[string]string{
	"en": "Assalamu alaikum,", "fr": "Assalamou alaykoum,", "zh-Hans": "愿您平安：", "fa": "سلام علیکم،", "bn": "আসসালামু আলাইকুম,",
}

// Dir is the direction in which a language is written, for the attribute of that name.
func Dir(language string) string {
	if language == "fa" {
		return "rtl"
	}
	return "ltr"
}

// Mail renders the letter for one address.
func (l Letter) Mail(to string) (Mail, error) {
	greeting := greetings[l.Language]
	if greeting == "" {
		greeting = greetings["en"]
	}
	var text strings.Builder
	for _, p := range append([]string{greeting}, l.Before...) {
		text.WriteString(p + "\n\n")
	}
	if l.Button.URL != "" {
		text.WriteString(l.Button.Words + ":\n" + l.Button.URL + "\n\n")
	}
	for _, p := range l.After {
		text.WriteString(p + "\n\n")
	}
	text.WriteString("QuranPrism\n")
	if len(l.Foot) > 0 {
		text.WriteString("\n-- \n")
	}
	for _, f := range l.Foot {
		text.WriteString(f.Words + ":\n" + f.URL + "\n")
	}

	var html bytes.Buffer
	err := letterHTML.Execute(&html, struct {
		Letter
		Greeting, Dir string
	}{l, greeting, Dir(l.Language)})
	if err != nil {
		return Mail{}, err
	}
	return Mail{To: to, Subject: l.Subject, Text: text.String(), HTML: html.String()}, nil
}

var letterHTML = template.Must(template.New("letter").Parse(`<!doctype html>
<html lang="{{.Language}}" dir="{{.Dir}}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{{.Subject}}</title></head>
<body style="margin:0;padding:24px;background:#f8f2e6;color:#1b211a;font-family:system-ui,sans-serif;font-size:16px;line-height:1.6">
<div dir="{{.Dir}}" style="max-width:512px;margin:0 auto;padding:24px;background:#fffdf8;border-top:3px solid #a37828">
<p>{{.Greeting}}</p>
{{range .Before}}<p>{{.}}</p>
{{end}}{{if .Button.URL}}<p style="margin:24px 0"><a href="{{.Button.URL}}" style="display:inline-block;padding:12px 20px;background:#14452f;color:#fffaf0;text-decoration:none;border-radius:6px">{{.Button.Words}}</a></p>
{{end}}{{range .After}}<p>{{.}}</p>
{{end}}<p>QuranPrism</p>
{{if .Foot}}<p style="margin-top:24px;padding-top:12px;border-top:1px solid #ded3bd;font-size:14px;color:#5f6459">
{{range .Foot}}<a href="{{.URL}}" style="color:#5f6459">{{.Words}}</a><br>
{{end}}</p>
{{end}}</div>
</body>
</html>
`))

const nameMaxLen = 50

// Name makes what somebody calls themselves safe to stand in a mail to another person. A name
// is free text: it could hold a line break for a header, or an address that a mail program
// turns into a link on its own. It is empty when nothing is left.
func Name(s string) string {
	runes := []rune(s)
	var b strings.Builder
	for i, r := range runes {
		switch {
		case r == '\u200c' || r == '\u200d':
			b.WriteRune(r) // these belong to the spelling of Persian and Bangla
		case unicode.Is(unicode.Cf, r):
			// Invisible: it could turn the direction of the text, or hide in an address.
		case strings.ContainsRune(`/\:@<>＠：／`, r) || !unicode.IsGraphic(r):
			b.WriteRune(' ')
		default:
			b.WriteRune(r)
			// "evil.example" becomes "evil. example", which is no address. "A. Apu" stays.
			if strings.ContainsRune(".。．｡․", r) && i+1 < len(runes) {
				b.WriteRune(' ')
			}
		}
	}
	clean := []rune(strings.Join(strings.Fields(b.String()), " "))
	if len(clean) > nameMaxLen {
		clean = append(clean[:nameMaxLen], '…')
	}
	if strings.Trim(string(clean), "\u200c\u200d ") == "" {
		return ""
	}
	return Isolate(string(clean))
}

// Isolate keeps a name or an address from turning the sentence around it, when one of them is
// written from right to left and the other is not.
func Isolate(s string) string { return "\u2068" + s + "\u2069" }
