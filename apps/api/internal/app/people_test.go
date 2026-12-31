package app

import (
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

// aboutPeople are the queries that read users themselves. Everything else that shows somebody to
// others, or looks them up, joins present_people, where nobody is who is barred or leaving (S89).
var aboutPeople = map[string]string{
	"ListPermissionsForUser":                 "what somebody may do; leaves out who is leaving",
	"CountUsersWithPermissionExcludingUser":  "who else could administrate; leaves out who is leaving",
	"CountUsersWithPermissionExcludingGroup": "the same", "CountUsersWithPermissionExcludingMembership": "the same",
	"ListMembersOfGroup": "staff see the account until it is gone", "ListUsers": "staff", "ListAuditLog": "staff",
	"ListSources": "staff", "ListPermissionRecords": "staff", "ListCountryBlocks": "staff",
	"ListTextVersions": "staff", "ListImportChecks": "staff", "ListSurahComparisons": "staff",
	"ListAudioUploads": "staff", "ListVoiceConfirmations": "staff", "ListListeningChecks": "staff",
	"ListSurahStandings": "staff", "ListAudioFindings": "staff",
	"ListLoginAttemptsOfUser": "one's own", "DeleteLoginAttemptsOfUser": "erasing", "DeleteLoginAttemptsOfNobody": "erasing", "ListAddressesOfUser": "erasing",
	"ListOtherStaff":     "erasing: whose name stays",
	"RecordLoginAttempt": "whose attempt it is, and tells nobody",
	"CreateUser":         "signing up", "GetNotificationForEmail": "the recipient's own; asks present_people whether they are there",
	"SetNotificationPreference": "one's own", "GetUnsubscribe": "one's own, by the link of a mail",
	"ListPeopleToErase": "who is leaving", "LockUserToErase": "erasing", "EraseUser": "erasing",
	"LockUser": "one's own", "LockPeople": "keeps somebody from being erased, and shows nothing",
	"GetUserByID": "one's own", "GetUserByEmail": "signing in", "GetAccountState": "whether a session goes on",
	"UpdateUserProfile": "one's own", "UpdateUserPassword": "one's own", "ChangeUserEmail": "one's own", "MarkUserEmailVerified": "one's own",
	"StartUserDeletionGrace": "one's own", "CancelUserDeletionGrace": "one's own", "SetUserDisabled": "staff",
}

func TestOthersSeeOnlyWhoIsPresent(t *testing.T) {
	files, err := filepath.Glob("../db/queries/*.sql")
	if err != nil || len(files) < 10 {
		t.Fatalf("%d files: %v", len(files), err)
	}
	query := regexp.MustCompile(`(?s)-- name: (\w+) :\w+\n(.*?)(?:\n-- name:|\z)`)
	comment := regexp.MustCompile(`--[^\n]*`)
	users := regexp.MustCompile(`(?i)\b(from|join|using|update|into|,)\s+users\b`)
	found := map[string]bool{}
	for _, f := range files {
		raw, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for text := string(raw); ; {
			at := query.FindStringSubmatchIndex(text)
			if at == nil {
				break
			}
			name, body := text[at[2]:at[3]], text[at[4]:at[5]]
			if users.MatchString(comment.ReplaceAllString(body, "")) {
				found[name] = true
				if aboutPeople[name] == "" {
					t.Errorf("%s reads users. If it shows somebody to others it joins present_people; if not, say in the list why", name)
				}
			}
			text = text[at[5]:]
		}
	}
	for name := range aboutPeople {
		if !found[name] {
			t.Errorf("%s is in the list, and does not read users", name)
		}
	}
}
