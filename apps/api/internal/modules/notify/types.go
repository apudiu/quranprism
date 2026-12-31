package notify

import (
	"errors"
	"fmt"
	"slices"

	"github.com/danielgtaylor/huma/v2"
)

// Type is one kind of notification. Only the values below exist: another module cannot make
// one up, and the empty one is refused by Send.
type Type struct{ *definition }

// definition is all there is to say about a type.
type definition struct {
	name   string
	entity string // what it is about, and where a click leads
	// fromPerson: somebody did it, and is named. Else it comes from the system.
	fromPerson bool
	// What Data carries. A field that is not named here is refused.
	needsReason, mayNameReciter bool
	// page of the web app that the email leads to; {id} is the entity.
	page string
	mail map[string]mailWords // by language, in words.go
}

// types is every Type, in the order of the settings page.
var types []Type

func newType(d definition) Type {
	d.mail = typeWords[d.name]
	t := Type{&d}
	types = append(types, t)
	return t
}

// The types of NOT-10. Those of NOT-15 come with their features.
var (
	// PlaylistSharedToYou: somebody was added to the recipients of a playlist.
	PlaylistSharedToYou = newType(definition{
		name: "playlist_shared_to_you", entity: "playlist", fromPerson: true, page: "/playlists/{id}",
	})
	// PlaylistReciterUnavailable: a Reciter that a playlist of the recipient uses was
	// withdrawn (PL-21). Data may name the Reciter; when several are, the last one stands.
	PlaylistReciterUnavailable = newType(definition{
		name: "playlist_reciter_unavailable", entity: "playlist", mayNameReciter: true, page: "/playlists/{id}",
	})
	// PublicLinkDisabled: staff turned off the public link of a playlist of the recipient.
	// Data says why (ADM-19); the entity is the playlist, and the page shows the reason.
	PublicLinkDisabled = newType(definition{
		name: "public_link_disabled", entity: "playlist", needsReason: true, page: "/notifications",
	})
)

func typeNamed(name string) (Type, bool) {
	i := slices.IndexFunc(types, func(t Type) bool { return t.name == name })
	if i < 0 {
		return Type{}, false
	}
	return types[i], true
}

// NotificationData is what a type carries besides its entity. Never the name of a person or of
// a playlist: those are looked up when they are shown, and go when they are deleted.
type NotificationData struct {
	Reciter string `json:"reciter,omitempty" doc:"playlist_reciter_unavailable: the slug of the Reciter."`
	Reason  string `json:"reason,omitempty" doc:"public_link_disabled: why, in the words of staff. Plain text."`
}

// check finds the mistakes of a sender. All of them are faults in our code.
func (e Event) check() error {
	d := e.Type.definition
	if d == nil {
		return errors.New("notify: an event without a type")
	}
	var err error
	switch {
	case e.EntityType != d.entity:
		err = fmt.Errorf("is about a %s and not a %q", d.entity, e.EntityType)
	case d.fromPerson != (e.Actor != nil):
		err = fmt.Errorf("comes from a person: %v", d.fromPerson)
	case d.needsReason != (e.Data.Reason != ""):
		err = fmt.Errorf("has a reason: %v", d.needsReason)
	case !d.mayNameReciter && e.Data.Reciter != "":
		err = errors.New("carries no Reciter")
	}
	if err != nil {
		return fmt.Errorf("notify: %s %w", d.name, err)
	}
	return nil
}

// NotificationType is the name of a Type in the API.
type NotificationType string

// Schema satisfies huma.SchemaProvider.
func (NotificationType) Schema(huma.Registry) *huma.Schema {
	names := make([]any, len(types))
	for i, t := range types {
		names[i] = t.name
	}
	s := &huma.Schema{Type: huma.TypeString, Enum: names, Description: "What happened."}
	s.PrecomputeMessages()
	return s
}
