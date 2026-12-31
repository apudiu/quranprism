package recitation

import (
	"context"
	"slices"
	"strings"
	"unicode"

	"github.com/google/uuid"
	"golang.org/x/text/cases"
	"golang.org/x/text/unicode/norm"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// Comparing names finds mistakes and proves nothing: whoever writes another name gets past
// it. So the page asks the person as well (SRC-15).

// sameName compares what people hear in a name: its letters, vowel signs and digits. Case,
// blanks, dots, other signs and what nobody sees make no other name.
func sameName(a, b string) bool {
	key := heard(a)
	return key != "" && key == heard(b)
}

func heard(name string) string {
	return strings.Map(func(c rune) rune {
		if unicode.IsLetter(c) || unicode.IsMark(c) && !unicode.Is(unicode.Variation_Selector, c) && c != '\u034f' || unicode.IsNumber(c) {
			return c
		}
		return -1
	}, norm.NFKC.String(cases.Fold().String(norm.NFKC.String(name))))
}

// narrates says whether this may be the narrator: by the name of the Reciter, or because they
// signed that the voice is theirs or human.
func narrates(ctx context.Context, tx db.Tx, r sqlcdb.Reciter, name string) (bool, error) {
	if r.Name != nil && sameName(*r.Name, name) {
		return true, nil
	}
	signers, err := tx.ListSigners(ctx, r.ID)
	return slices.ContainsFunc(signers, func(s string) bool { return sameName(s, name) }), err
}

// signs says whether a statement by this name can be that of the Reciter: what was recorded
// for us is signed by the narrator, and anything else by whoever the publisher lets sign.
func signs(r sqlcdb.Reciter, name string) bool {
	return !r.Commissioned || r.Name != nil && sameName(*r.Name, name)
}

// endOwnChecks ends the listening checks of whoever turned out to be the narrator, after the
// Reciter got another name or somebody signed, and withdraws the Surahs that rested on them.
func endOwnChecks(ctx context.Context, tx db.Tx, r sqlcdb.Reciter) (ended int, fell []int16, err error) {
	checks, err := tx.ListOpenListeningChecks(ctx, r.ID)
	if err != nil {
		return 0, nil, err
	}
	var own []uuid.UUID
	for _, c := range checks {
		if is, err := narrates(ctx, tx, r, c.ListenedBy); err != nil {
			return 0, nil, err
		} else if is {
			own = append(own, c.ID)
		}
	}
	if len(own) == 0 {
		return 0, nil, nil
	}
	if err := tx.EndTheseListeningChecks(ctx, own); err != nil {
		return 0, nil, err
	}
	fell, err = withdrawFallen(ctx, tx, r.ID, nil, "whoever listened to it turned out to be the narrator, by name")
	return len(own), fell, err
}

// renamed does what follows from another name. What was recorded for us was signed by the
// narrator by name, so it has to be signed anew.
func renamed(ctx context.Context, tx db.Tx, who audit.Actor, before, after sqlcdb.Reciter) (map[string]any, error) {
	if before.Name == nil && after.Name == nil || before.Name != nil && after.Name != nil && *before.Name == *after.Name {
		return nil, nil
	}
	more := map[string]any{}
	if after.Commissioned && (before.Name == nil || after.Name == nil || !sameName(*before.Name, *after.Name)) {
		n, err := tx.WithdrawConfirmationsOfReciter(ctx, sqlcdb.WithdrawConfirmationsOfReciterParams{
			ReciterID: after.ID, Reason: "the Reciter got another name", WithdrawnBy: staff.ActorID(who),
		})
		if err != nil {
			return nil, err
		}
		more["voice_confirmations_withdrawn"] = n
	}
	n, fell, err := endOwnChecks(ctx, tx, after)
	more["listening_checks_ended"], more["surahs_withdrawn"] = n, fell
	return more, err
}
