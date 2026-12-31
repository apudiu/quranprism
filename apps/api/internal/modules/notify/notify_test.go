package notify

import (
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/user"
)

func TestTypesAreThoseOfThePRD(t *testing.T) {
	var names []string
	for _, x := range types {
		names = append(names, x.name)
	}
	if want := []string{"playlist_shared_to_you", "playlist_reciter_unavailable", "public_link_disabled"}; !slices.Equal(names, want) {
		t.Errorf("%v, want %v", names, want)
	}
}

// A sender that is wrong fails in its first test and not in front of somebody.
func TestEventsThatAreRefused(t *testing.T) {
	who := uuid.New()
	shared := Event{Type: PlaylistSharedToYou, Actor: &who, EntityType: "playlist"}
	withdrawn := Event{Type: PlaylistReciterUnavailable, EntityType: "playlist", Data: NotificationData{Reciter: "x"}}
	disabled := Event{Type: PublicLinkDisabled, EntityType: "playlist", Data: NotificationData{Reason: "x"}}
	for name, c := range map[string]struct {
		event  Event
		change func(*Event)
		ok     bool
	}{
		"shared":                    {shared, func(*Event) {}, true},
		"withdrawn":                 {withdrawn, func(*Event) {}, true},
		"withdrawn, no Reciter":     {withdrawn, func(e *Event) { e.Data.Reciter = "" }, true},
		"disabled":                  {disabled, func(*Event) {}, true},
		"no type":                   {shared, func(e *Event) { e.Type = Type{} }, false},
		"another entity":            {shared, func(e *Event) { e.EntityType = "bookmark" }, false},
		"no entity":                 {shared, func(e *Event) { e.EntityType = "" }, false},
		"shared by nobody":          {shared, func(e *Event) { e.Actor = nil }, false},
		"the system has a person":   {withdrawn, func(e *Event) { e.Actor = &who }, false},
		"disabled without a reason": {disabled, func(e *Event) { e.Data.Reason = "" }, false},
		"shared with a reason":      {shared, func(e *Event) { e.Data.Reason = "x" }, false},
		"disabled names a Reciter":  {disabled, func(e *Event) { e.Data.Reciter = "x" }, false},
	} {
		e := c.event
		c.change(&e)
		if err := e.check(); (err == nil) != c.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestWordsInEveryLanguage(t *testing.T) {
	english := commonWords["en"]
	for _, l := range user.UILanguages {
		language := string(l)
		w := commonWords[language]
		for i, s := range []string{w.somebody, w.stop, w.settings, w.ask, w.inbox, w.button, w.done, w.again, w.goneTitle, w.gone} {
			if s == "" || language != "en" && s == []string{english.somebody, english.stop, english.settings, english.ask, english.inbox, english.button, english.done, english.again, english.goneTitle, english.gone}[i] {
				t.Errorf("%s: common text %d is %q", language, i, s)
			}
		}
		for _, x := range types {
			m, en := x.mail[language], x.mail["en"]
			if m.subject == "" || m.text == "" || m.button == "" || m.kind == "" || language != "en" && (m.subject == en.subject || m.text == en.text || m.kind == en.kind) {
				t.Errorf("%s, %s: %+v", language, x.name, m)
			}
			for _, s := range []string{m.subject, m.text} {
				if strings.Contains(s, "{name}") != x.fromPerson {
					t.Errorf("%s, %s: names somebody or does not: %q", language, x.name, s)
				}
			}
			if strings.Contains(m.kind+m.button, "{") {
				t.Errorf("%s, %s: %+v", language, x.name, m)
			}
		}
	}
}

func TestTheEmail(t *testing.T) {
	id := uuid.New()
	n := sqlcdb.GetNotificationForEmailRow{
		Type: PlaylistSharedToYou.name, EntityID: id, Email: "a@b.test", UiLanguage: "fa",
		ActorName: "http://evil.example/\r\nBcc: x@y.test <b>",
	}
	m, err := write(PlaylistSharedToYou, n, "https://qp.test", "t0ken")
	if err != nil {
		t.Fatal(err)
	}
	stop := "https://qp.test/v1/notifications/unsubscribe?token=t0ken"
	if m.To != "a@b.test" || m.Unsubscribe != stop {
		t.Errorf("%+v", m)
	}
	for _, body := range []string{m.Text, m.HTML} {
		for _, want := range []string{"https://qp.test/fa/playlists/" + id.String(), "https://qp.test/fa/settings", stop} {
			if !strings.Contains(body, want) {
				t.Errorf("no %s in %s", want, body)
			}
		}
	}
	for _, s := range []string{m.Subject, m.Text, m.HTML} {
		for _, never := range []string{"http://evil", "evil.example", "x@y", "<b>", "{"} {
			if strings.Contains(s, never) {
				t.Errorf("%q in %s", never, s)
			}
		}
	}
	if strings.ContainsAny(m.Subject, "\r\n") {
		t.Errorf("%q", m.Subject)
	}

	n.ActorName, n.UiLanguage = "://", "xx"
	m, err = write(PlaylistSharedToYou, n, "https://qp.test", "t0ken")
	if err != nil || m.Subject != "Somebody shared a playlist with you" || !strings.Contains(m.Text, "/en/playlists/") {
		t.Errorf("%+v, %v", m, err)
	}
}
