//go:build !linux

package media

import "time"

// limitProcess does nothing: only Linux can limit a program that runs already, and every
// worker that takes files of others runs there.
func limitProcess(int, time.Duration) error { return nil }

// hideFromChildren does nothing here either.
func hideFromChildren() error { return nil }
