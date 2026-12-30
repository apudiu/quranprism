// Package router holds the contract between domain modules and the app that
// composes them. It is a leaf, because the app imports the modules and they
// cannot import it back.
package router

import "github.com/danielgtaylor/huma/v2"

// Registrar is what the HTTP handler of every domain module implements. It
// registers its operations, each through a middleware.Guard, which says who may
// call it.
type Registrar interface {
	Register(api huma.API)
}
