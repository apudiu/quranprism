package main

import (
	"github.com/spf13/cobra"

	"github.com/apudiu/quranprism/api/internal/app"
)

// newOpenAPICmd prints the API document. `make client` turns it into the
// TypeScript client.
func newOpenAPICmd() *cobra.Command {
	return &cobra.Command{
		Use:   "openapi",
		Short: "Print the OpenAPI document; needs no database",
		RunE: func(cmd *cobra.Command, _ []string) error {
			doc, err := app.OpenAPI()
			if err != nil {
				return err
			}
			_, err = cmd.OutOrStdout().Write(doc)
			return err
		},
	}
}
