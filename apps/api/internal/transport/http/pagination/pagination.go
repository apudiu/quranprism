// Package pagination is the ?limit=&offset= convention of every list endpoint.
package pagination

// Query is embedded in the input of a list endpoint. Huma fills in the defaults and
// rejects what is out of range with a 422. The largest offset is what an int32 of the
// database holds.
type Query struct {
	Limit  int `query:"limit" default:"20" minimum:"1" maximum:"100" doc:"How many items to return."`
	Offset int `query:"offset" default:"0" minimum:"0" maximum:"2147483647" doc:"How many items to skip."`
}

// Page is one page of a list, with what is needed to show page numbers.
type Page[T any] struct {
	Items  []T   `json:"items"`
	Total  int64 `json:"total" doc:"How many items there are on all pages."`
	Limit  int   `json:"limit"`
	Offset int   `json:"offset"`
}

// Of builds the page that answers q. Without items the list is empty, never null.
func Of[T any](q Query, items []T, total int64) Page[T] {
	if items == nil {
		items = []T{}
	}
	return Page[T]{Items: items, Total: total, Limit: q.Limit, Offset: q.Offset}
}
