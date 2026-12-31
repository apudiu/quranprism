// Package param holds types for parameters in an address that may be absent.
package param

import (
	"reflect"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
)

// ID is an id that filters a list. It knows whether it was sent: an id that nothing has finds
// nothing, and only one that was not sent filters nothing. A uuid.UUID cannot tell the two
// apart, because uuid.Nil can be sent as well.
type ID struct {
	value uuid.UUID
	sent  bool
}

// Schema satisfies huma.SchemaProvider: for a client it is an id as every other.
func (ID) Schema(r huma.Registry) *huma.Schema {
	return huma.SchemaFromType(r, reflect.TypeFor[uuid.UUID]())
}

// Receiver satisfies huma.ParamWrapper.
func (p *ID) Receiver() reflect.Value { return reflect.ValueOf(&p.value).Elem() }

// OnParamSet satisfies huma.ParamReactor.
func (p *ID) OnParamSet(sent bool, _ any) { p.sent = sent }

// Ptr is nil when no id was sent.
func (p ID) Ptr() *uuid.UUID {
	if !p.sent {
		return nil
	}
	return &p.value
}
