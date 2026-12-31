package storage

import "go.uber.org/fx"

// Module provides the *Store with the keys that this kind of process has.
func Module(role Role) fx.Option {
	return fx.Module("storage", fx.Supply(role), fx.Provide(New))
}
