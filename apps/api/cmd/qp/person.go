package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/spf13/cobra"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/app"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/privacy"
)

// user:export and user:erase are for people who cannot sign in and ask by mail (S91). Whoever
// runs them has made sure first who is asking: docs/RUNNING.md, "Somebody asks for their data".

func newUserExportCmd() *cobra.Command {
	var out string
	cmd := personCmd("user:export", "Write the copy of the data of somebody who cannot sign in", func(ctx context.Context, cmd *cobra.Command, svc *privacy.Service, person sqlcdb.User, reason string) error {
		return exportPerson(ctx, cmd, svc, person, reason, out)
	})
	cmd.Flags().StringVar(&out, "out", "", "The file to write, which must not exist yet; - for the output")
	_ = cmd.MarkFlagRequired("out")
	return cmd
}

func newUserEraseCmd() *cobra.Command {
	return personCmd("user:erase", "Erase somebody who cannot sign in, at once and for good", erasePerson)
}

// personCmd is what both have in common.
func personCmd(use, short string, do func(context.Context, *cobra.Command, *privacy.Service, sqlcdb.User, string) error) *cobra.Command {
	var id, reason string
	cmd := &cobra.Command{Use: use, Short: short, RunE: func(cmd *cobra.Command, _ []string) error {
		person, err := uuid.Parse(id)
		if err != nil {
			return errors.New("--id has to be the id of a user")
		}
		if strings.TrimSpace(reason) == "" {
			return errors.New("--reason is empty")
		}
		var svc *privacy.Service
		if err := app.Tool(fx.Populate(&svc)); err != nil {
			return err
		}
		ctx, cancel := context.WithTimeout(cmd.Context(), 30*time.Minute)
		defer cancel()
		u, err := svc.Person(ctx, person)
		if err != nil {
			return err
		}
		return do(ctx, cmd, svc, u, reason)
	}}
	cmd.Flags().StringVar(&id, "id", "", "Id of the user, as the admin app shows it")
	cmd.Flags().StringVar(&reason, "reason", "", "Which request it is, for the audit log. It stays there: no name and no address")
	_ = cmd.MarkFlagRequired("id")
	_ = cmd.MarkFlagRequired("reason")
	return cmd
}

func exportPerson(ctx context.Context, cmd *cobra.Command, svc *privacy.Service, person sqlcdb.User, reason, path string) error {
	by := audit.Actor{Kind: audit.KindCLI}
	if path == "-" {
		return svc.ExportFor(ctx, by, person.ID, reason, cmd.OutOrStdout())
	}
	// Only for whoever runs this, and never into a file that others may read already.
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600) //nolint:gosec // staff name it
	if err != nil {
		return err
	}
	if err := errors.Join(svc.ExportFor(ctx, by, person.ID, reason, f), f.Close()); err != nil {
		return errors.Join(err, os.Remove(path))
	}
	_, err = fmt.Fprintf(cmd.OutOrStdout(), "%s holds the data of %s. Hand it over, and delete it here.\n", path, person.Email)
	return err
}

func erasePerson(ctx context.Context, cmd *cobra.Command, svc *privacy.Service, person sqlcdb.User, reason string) error {
	out := cmd.OutOrStdout()
	if _, err := fmt.Fprintf(out, "%s\n  name:    %s\n  address: %s\n  since:   %s\n", person.ID, person.Name, person.Email, person.CreatedAt.UTC().Format(time.RFC1123)); err != nil {
		return err
	}
	if person.IsDisabled {
		_, _ = fmt.Fprintln(out, "  the account is disabled")
	}
	_, _ = fmt.Fprint(out, "This deletes the account and everything in it, at once. Nobody can undo it.\nType the address to go on: ")
	answer, err := bufio.NewReader(cmd.InOrStdin()).ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	if !strings.EqualFold(strings.TrimSpace(answer), person.Email) {
		return errors.New("that is not the address; nothing was done")
	}
	if err := svc.EraseNow(ctx, audit.Actor{Kind: audit.KindCLI}, person.ID, reason); err != nil {
		return err
	}
	_, err = fmt.Fprintln(out, "\nErased. A worker removes what lies outside of the database, and sends the last mail.")
	return err
}
