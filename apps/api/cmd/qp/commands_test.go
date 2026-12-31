package main

import (
	"testing"

	"github.com/spf13/cobra"
)

// Whoever adds a command has to say in commands() how it looks at CATALOG_MODE.
func TestEveryCommandSaysHowItLooksAtTheMode(t *testing.T) {
	for _, c := range commands() {
		if c.mode == undecided {
			t.Errorf("%s does not say it", c.Name())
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
