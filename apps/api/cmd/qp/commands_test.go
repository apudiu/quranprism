package main

import (
	"testing"

	"github.com/spf13/cobra"
)

// Whoever adds a command has to say in commands() how it looks at CATALOG_MODE.
func TestEveryCommandSaysHowItLooksAtTheMode(t *testing.T) {
	// Everything that is not named here writes to the database, or could.
	want := map[string]modeCheck{
		"serve:api": atItsStart, "serve:worker": atItsStart, "serve:cron": atItsStart,
		"migrate:up": sameModeOrNew, "migrate:down": sameModeOrNew, "migrate:queue": sameModeOrNew,
		"migrate:fresh": noCheck, "migrate:status": noCheck, "storage:setup": noCheck, "openapi": noCheck,
	}
	for _, c := range commands() {
		is, named := want[c.Name()]
		if !named {
			is = sameMode
		}
		if c.mode != is {
			t.Errorf("%s says %d, want %d", c.Name(), c.mode, is)
		}
	}
	// And one that forgot does not run.
	ran := false
	root := newRoot([]command{{Command: &cobra.Command{Use: "new", RunE: func(*cobra.Command, []string) error {
		ran = true
		return nil
	}}}})
	root.SetArgs([]string{"new"})
	root.SilenceUsage = true
	if err := root.ExecuteContext(t.Context()); err == nil || ran {
		t.Errorf("it ran: %v, %v", ran, err)
	}
}
