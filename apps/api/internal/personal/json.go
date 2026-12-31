package personal

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
)

const indent = "  "

// List is a part of an export that may be long. It hands over one item after the other, and
// each is written before the next one is read.
type List func(yield func(item any) error) error

const pageOfList = 500

// Paged makes a List of a query that takes a limit and an offset. In a snapshot nothing moves
// between two pages.
func Paged[T any](page func(limit, offset int32) ([]T, error)) List {
	return func(yield func(any) error) error {
		for offset := int32(0); ; offset += pageOfList {
			rows, err := page(pageOfList, offset)
			if err != nil {
				return err
			}
			for _, r := range rows {
				if err := yield(r); err != nil {
					return err
				}
			}
			if len(rows) < pageOfList {
				return nil
			}
		}
	}
}

// write is json.MarshalIndent, but that a List inside of maps is not collected first.
func write(w *bufio.Writer, v any, at string) error {
	switch v := v.(type) {
	case List:
		_, _ = w.WriteString("[")
		first := true
		err := v(func(item any) error {
			if !first {
				_, _ = w.WriteString(",")
			}
			first = false
			if _, err := w.WriteString("\n" + at + indent); err != nil {
				return err // nobody reads any more
			}
			return write(w, item, at+indent)
		})
		if err != nil {
			return err
		}
		if !first {
			_, _ = w.WriteString("\n" + at)
		}
		_, err = w.WriteString("]")
		return err
	case map[string]any:
		_, _ = w.WriteString("{")
		for i, name := range slices.Sorted(maps.Keys(v)) {
			if i > 0 {
				_, _ = w.WriteString(",")
			}
			if err := writeMember(w, name, v[name], at+indent); err != nil {
				return err
			}
		}
		_, err := w.WriteString("\n" + at + "}")
		return err
	}
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false) // people read it
	enc.SetIndent(at, indent)
	if err := enc.Encode(v); err != nil {
		return fmt.Errorf("personal: encode: %w", err)
	}
	_, err := w.Write(bytes.TrimSuffix(b.Bytes(), []byte("\n")))
	return err
}

func writeMember(w *bufio.Writer, name string, v any, at string) error {
	key, err := json.Marshal(name)
	if err != nil {
		return fmt.Errorf("personal: encode: %w", err)
	}
	_, _ = w.WriteString("\n" + at + string(key) + ": ")
	return write(w, v, at)
}
