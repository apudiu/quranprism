package catalog

import (
	"net/http"
	"time"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

var (
	errLanguageNotFound   = httperr.New(http.StatusNotFound, "language_not_found", "there is no such Language")
	errSourceNotFound     = httperr.New(http.StatusNotFound, "source_not_found", "there is no such Source")
	errRecordNotFound     = httperr.New(http.StatusNotFound, "permission_record_not_found", "there is no such permission record")
	errTranslatorNotFound = httperr.New(http.StatusNotFound, "translator_not_found", "there is no such Translator")
	errEditionNotFound    = httperr.New(http.StatusNotFound, "edition_not_found", "there is no such Edition")
	errBlockNotFound      = httperr.New(http.StatusNotFound, "country_block_not_found", "there is no such block")

	errTextNotFound    = httperr.New(http.StatusNotFound, "text_version_not_found", "there is no such text version")
	errFindingNotFound = httperr.New(http.StatusNotFound, "finding_not_found", "there is no such finding")

	errTextTooLarge   = httperr.New(http.StatusRequestEntityTooLarge, "text_too_large", "a text may have 20 MB at most, and a mapping 1 MB")
	errTextEmpty      = httperr.New(http.StatusUnprocessableEntity, "text_empty", "there is nothing in this file")
	errMappingMissing = httperr.InvalidAs("mapping_missing", "mapping", "this Edition counts its Ayahs in another way than our 6,236: a file is needed that says which of ours each of its Ayahs is (docs/IMPORT-TEXTS.md)")
	errMappingUnknown = httperr.InvalidAs("mapping_missing", "mapping", "there is no such mapping for this Edition: upload it first")
	errFindingsOpen   = httperr.New(http.StatusConflict, "findings_open", "something about this text is not answered yet")
	errUnknownRules   = httperr.New(http.StatusConflict, "unknown_rules", "this text was made by rules that this program does not know, so it cannot be checked")
	errAnswerAlone    = httperr.New(http.StatusConflict, "answer_alone", "a printed number that is not that of its Ayah is answered by itself, for each Ayah")
	errNotCompared    = httperr.New(http.StatusConflict, "not_compared", "not every Surah was compared with the publisher's own page or book")
	errFindingsOther  = httperr.New(http.StatusConflict, "findings_changed", "there are not as many open findings like this as you were shown: look at them again")

	errPurged       = httperr.New(http.StatusConflict, "source_purged", "a purge of this Source was asked for, which is final: begin anew with another one")
	errWithdrawn    = httperr.New(http.StatusConflict, "permission_withdrawn", "this permission was withdrawn already")
	errSlugMismatch = httperr.InvalidAs("slug_mismatch", "slug", "this is not the slug of the Source")

	errDocumentMissing  = httperr.InvalidAs("document_missing", "document", "there is no such document for this Source: upload it first")
	errDocumentTooLarge = httperr.New(http.StatusRequestEntityTooLarge, "document_too_large", "a document may have 20 MB at most")
	errDocumentUnusable = httperr.New(http.StatusUnprocessableEntity, "document_unusable", "only a whole PDF, JPEG or PNG, or a mail saved as a file (.eml)")
	errUploadBroken     = httperr.New(http.StatusBadRequest, "upload_broken", "the file did not arrive to its end")
	errStoreAway        = &httperr.E{
		Status: http.StatusServiceUnavailable, Code: "files_unavailable",
		Message: "the file store does not answer, try again in a moment", RetryAfter: 10 * time.Second,
	}
)

func stateConflict(what, state string) *httperr.E {
	return httperr.New(http.StatusConflict, "wrong_state", "this cannot be done to "+what+" that is "+state)
}

// byConstraint says in words what the database refuses. The rules themselves are in the
// migration and nowhere else.
var byConstraint = map[string]*httperr.E{
	"languages_tag":          httperr.Invalid("tag", "no BCP 47 tag that we take, such as en, zh-Hans or es-419"),
	"languages_tag_unique":   httperr.New(http.StatusConflict, "language_exists", "there is a Language with this tag"),
	"languages_name_native":  httperr.Invalid("name_native", "a name is needed"),
	"languages_name_english": httperr.Invalid("name_english", "a name is needed"),
	"arabic_is_fixed":        httperr.New(http.StatusConflict, "arabic_is_fixed", "Arabic is always there, and runs from right to left"),

	"sources_slug":                  errSlug,
	"sources_slug_unique":           errSlugTaken,
	"sources_name":                  httperr.Invalid("name", "a name is needed"),
	"sources_decision_has_a_reason": httperr.Invalid("reason", "a reason is needed"),
	"sources_purge_is_final":        errPurged,
	// The answers are asked for before, so it is the description that says nothing.
	"sources_approval_meets_the_criteria": httperr.InvalidAs("criteria_not_met", "description", "an approved Source needs its own description of its approach"),

	"arabic_has_no_translator":     httperr.InvalidAs("arabic_has_no_translator", "language_id", "Arabic is what is translated, and has no Translators"),
	"translators_name":             httperr.Invalid("name", "a name is needed"),
	"translators_name_unique":      httperr.New(http.StatusConflict, "translator_exists", "this Language has a Translator of this name"),
	"translators_language_id_fkey": httperr.Invalid("language_id", "there is no such Language"),

	"editions_slug":               errSlug,
	"editions_slug_unique":        errSlugTaken,
	"editions_title":              httperr.Invalid("title", "a title is needed"),
	"editions_year":               httperr.Invalid("year", "a year with four digits, or 0 for none"),
	"editions_isbn":               errISBN,
	"editions_translator_id_fkey": httperr.Invalid("translator_id", "there is no such Translator"),

	"permission_records_followed_once":           httperr.New(http.StatusConflict, "permission_followed_already", "another record follows this one already: follow that one"),
	"permission_records_follow_their_own":        httperr.Invalid("follows_id", "this Source has no such record"),
	"permission_records_countries":               errNoCountry,
	"permission_records_worldwide_or_countries":  httperr.Invalid("countries", "either worldwide is true, or the countries are named"),
	"permission_records_credit":                  httperr.Invalid("credit", "the wording of the credit is needed"),
	"permission_records_dates_in_order":          httperr.Invalid("valid_until", "the last day is before the first"),
	"permission_records_document_name":           httperr.Invalid("document_name", "a name is needed"),
	"permission_records_withdrawal_has_a_reason": httperr.Invalid("reason", "a reason is needed"),
	"permission_scope_same_source":               httperr.Invalid("edition_ids", "this Source has no such Edition"),

	"text_versions_reason":            httperr.Invalid("reason", "a reason is needed"),
	"import_checks_reason":            httperr.Invalid("reason", "a reason is needed"),
	"text_versions_are_answered":      errFindingsOpen,
	"text_versions_are_compared":      errNotCompared,
	"surah_comparisons_say_with_what": httperr.Invalid("compared_with", "say with what it was compared"),

	"country_blocks_name_one":        httperr.Invalid("source_id", "name one: a Source or an Edition"),
	"country_blocks_country":         httperr.Invalid("country", "no country of ISO 3166-1"),
	"country_blocks_reason":          httperr.Invalid("reason", "a reason is needed"),
	"country_blocks_source_once":     errBlocked,
	"country_blocks_edition_once":    errBlocked,
	"country_blocks_source_id_fkey":  httperr.Invalid("source_id", "there is no such Source"),
	"country_blocks_edition_id_fkey": httperr.Invalid("edition_id", "there is no such Edition"),
}

var (
	errSlug      = httperr.Invalid("slug", "small letters, digits and single hyphens between them")
	errSlugTaken = httperr.New(http.StatusConflict, "slug_taken", "this slug is in use, and lasts")
	errISBN      = httperr.Invalid("isbn", "this is no ISBN: a digit is wrong or missing")
	errNoCountry = httperr.Invalid("countries", "a country is needed as two capital letters of ISO 3166-1, such as GB")
	errBlocked   = httperr.New(http.StatusConflict, "already_blocked", "this is blocked in that country already")
)
