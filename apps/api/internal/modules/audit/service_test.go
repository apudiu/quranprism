package audit

import (
	"strings"
	"testing"
)

// A row that does not say who did what to what is worth nothing. It is refused before the
// database is asked, so there is none here.
func TestIncompleteEntriesAreRefused(t *testing.T) {
	for want, p := range map[string]Params{
		"actor kind":   {Action: "group.create", SubjectType: "group"},
		"action":       {Actor: Actor{Kind: KindUser}, SubjectType: "group"},
		"subject_type": {Actor: Actor{Kind: KindCLI}, Action: "admin.grant"},
	} {
		if err := NewService(nil).Record(t.Context(), p); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("without %s: %v", want, err)
		}
	}
}
