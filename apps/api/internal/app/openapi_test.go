package app

import (
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"testing"
)

type param struct{ Name, In string }

type operation struct {
	OperationID string                `json:"operationId"`
	Description string                `json:"description"`
	Security    []map[string][]string `json:"security"`
	Parameters  []param               `json:"parameters"`
	Responses   map[string]struct {
		Content map[string]any `json:"content"`
	} `json:"responses"`
}

func operations(t *testing.T) map[string]map[string]operation {
	t.Helper()
	doc, err := OpenAPI()
	if err != nil {
		t.Fatal(err)
	}
	var d struct {
		Paths map[string]map[string]operation `json:"paths"`
	}
	if err := json.Unmarshal(doc, &d); err != nil {
		t.Fatal(err)
	}
	return d.Paths
}

// An operation without a check is open to everybody. Each of them is written down
// here, so that none is open by accident.
func TestOnlyTheseOperationsArePublic(t *testing.T) {
	public := []string{
		"sign-up", "verify-email", "resend-verification", "log-in", "refresh-session", "log-out",
		"forgot-password", "reset-password", "confirm-email-change",
		"list-surahs", "get-surah", "list-ayahs", "get-ayah", "list-juz",
		"show-unsubscribe", "unsubscribe",
	}
	seen := 0
	for path, methods := range operations(t) {
		for method, op := range methods {
			open := len(op.Security) == 0
			if open != slices.Contains(public, op.OperationID) {
				t.Errorf("%s %s (%s): public is %v", method, path, op.OperationID, open)
			}
			if open {
				seen++
			}
		}
	}
	if seen != len(public) {
		t.Errorf("%d public operations, want %d", seen, len(public))
	}
}

// Which permission an operation asks for. The Guard writes the description, so it says what
// is really checked.
func TestPermissionsOfTheAdminOperations(t *testing.T) {
	want := map[string]string{
		"list-groups": "group:view", "get-group": "group:view", "create-group": "group:create",
		"update-group": "group:update", "delete-group": "group:delete",
		"add-group-permission": "group:update", "remove-group-permission": "group:update",
		"add-user-to-group": "group:update", "remove-user-from-group": "group:update",
		"list-permissions": "permission:view", "get-permission": "permission:view",
		"list-users": "user:view", "get-user": "user:view",
		"disable-user": "user:disable", "enable-user": "user:disable",
		"list-audit-log": "audit_log:view",

		"list-languages": "language:view", "create-language": "language:create", "update-language": "language:update",
		"disable-language": "language:disable", "enable-language": "language:disable",
		"list-sources": "source:view", "get-source": "source:view", "create-source": "source:create", "update-source": "source:update",
		"approve-source": "source:update", "refuse-source": "source:update", "withdraw-source": "source:update",
		"show-source-purge": "source:purge", "purge-source": "source:purge",
		"list-permission-records": "source:view", "get-permission-record": "source:view",
		"create-permission-record": "source:update", "withdraw-permission-record": "source:update",
		"upload-permission-document": "source:update", "get-permission-document": "source:update",
		"list-country-blocks": "source:view", "create-country-block": "source:update", "delete-country-block": "source:update",
		"list-translators": "translator:view", "get-translator": "translator:view", "create-translator": "translator:create",
		"update-translator": "translator:update", "disable-translator": "translator:disable", "enable-translator": "translator:disable",
		"list-editions": "translator:view", "get-edition": "translator:view", "create-edition": "translator:create",
		"update-edition": "translator:update", "disable-edition": "translator:disable", "enable-edition": "translator:disable",
		"publish-edition": "edition:publish", "show-edition-in-demo": "edition:publish",

		"list-text-versions": "translator:view", "get-text-version": "translator:view", "list-text-segments": "translator:view",
		"list-surahs-of-text": "translator:view", "compare-surah-of-text": "edition:import_text",
		"list-text-findings": "translator:view", "count-text-findings": "translator:view",
		"compare-text-versions": "translator:view", "list-text-changes": "translator:view",
		"import-text": "edition:import_text", "upload-text-mapping": "edition:import_text", "get-text-file": "edition:import_text",
		"answer-text-finding": "edition:import_text", "answer-alike-text-findings": "edition:import_text",
		"complete-text-check": "edition:import_text", "refuse-text-version": "edition:import_text",
		"publish-text-version": "edition:publish", "withdraw-text-version": "edition:publish",

		"list-reciters": "reciter:view", "get-reciter": "reciter:view", "create-reciter": "reciter:create", "update-reciter": "reciter:update",
		"disable-reciter": "reciter:disable", "enable-reciter": "reciter:disable",
		"list-voice-confirmations": "reciter:view", "create-voice-confirmation": "source:update", "withdraw-voice-confirmation": "source:update",
		"get-voice-evidence": "source:update", "upload-raw-take": "source:update",
		"list-listening-checks": "reciter:view", "create-listening-check": "reciter:update", "withdraw-listening-check": "reciter:update",
		"list-reciter-surahs": "audio_file:view", "get-reciter-surah": "audio_file:view", "list-audio-files": "audio_file:view",
		"get-audio-file-address": "audio_file:view", "get-audio-file-cover": "audio_file:view", "list-audio-uploads": "audio_file:view",
		"upload-audio": "audio_file:upload", "upload-audio-zip": "audio_file:upload",

		"list-audio-findings": "audio_file:view", "clear-audio-finding": "reciter:update", "complete-audio-check": "reciter:update",
		"list-reciter-offers": "audio_file:view", "get-reciter-offer": "audio_file:view", "list-ending-offers": "reciter:view",
		"publish-reciter-surah": "reciter:publish", "withdraw-reciter-surah": "reciter:publish",
		"publish-reciter": "reciter:publish", "show-reciter-in-demo": "reciter:publish", "withdraw-reciter": "reciter:publish",
	}
	seen := 0
	for path, methods := range operations(t) {
		for _, op := range methods {
			if !strings.HasPrefix(path, "/v1/admin/") {
				continue
			}
			seen++
			if p := want[op.OperationID]; p == "" || op.Description != "Needs the permission `"+p+"`." {
				t.Errorf("%s: %q, want the permission %q", op.OperationID, op.Description, p)
			}
		}
	}
	if seen != len(want) {
		t.Errorf("%d operations, want %d", seen, len(want))
	}
}

// Also one that describes its answers itself says that there are errors, and in which form.
func TestEveryOperationNamesItsErrors(t *testing.T) {
	for path, methods := range operations(t) {
		for method, op := range methods {
			if op.Responses["default"].Content["application/problem+json"] == nil {
				t.Errorf("%s %s does not", method, path)
			}
		}
	}
}

// Huma ignores parameters in embedded types that are not exported, and says nothing.
func TestEveryParameterIsDeclared(t *testing.T) {
	inPath := regexp.MustCompile(`\{(\w+)\}`)
	cookies := []string{}
	for path, methods := range operations(t) {
		for method, op := range methods {
			for _, m := range inPath.FindAllStringSubmatch(path, -1) {
				if !slices.Contains(op.Parameters, param{m[1], "path"}) {
					t.Errorf("%s %s does not read %q", method, path, m[1])
				}
			}
			if slices.Contains(op.Parameters, param{"qp_refresh", "cookie"}) {
				cookies = append(cookies, op.OperationID)
			}
		}
	}
	slices.Sort(cookies)
	if want := []string{"change-password", "log-out", "refresh-session"}; !slices.Equal(cookies, want) {
		t.Errorf("the refresh cookie is read by %v, want %v", cookies, want)
	}
}

// The text comes from the pinned files, and no request can change it (CON-8, CMP-6).
func TestNothingWritesToTheText(t *testing.T) {
	for path, methods := range operations(t) {
		if strings.HasPrefix(path, "/v1/admin/text-versions/") { // of a translation, and only what a person says about it
			continue
		}
		if !strings.Contains(path, "surah") && !strings.Contains(path, "ayah") && !strings.Contains(path, "juz") {
			continue
		}
		for method, op := range methods {
			if method != "get" {
				t.Errorf("%s %s (%s)", method, path, op.OperationID)
			}
		}
	}
}
