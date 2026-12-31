//go:build integration

package app_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/platform/storage/storagetest"
)

// What serves requests has to run with its own keys, in the tests too: an operation that
// deletes from the private bucket would pass here otherwise and fail live.
func TestTheAPIHasNotTheKeysOfTheWorker(t *testing.T) {
	storagetest.Env(t)
	a, ctx := apptest.Start(t), t.Context()
	f, err := storage.Receive(strings.NewReader("hello"), 5)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = f.Close() }()
	key := "audio/" + uuid.NewString()
	if err := a.Files.Put(ctx, storage.Private, key, f, storage.PutOptions{}); err != nil {
		t.Fatal(err)
	}
	if a.Files.Delete(ctx, storage.Private, key) == nil || a.Files.Copy(ctx, storage.Private, storage.Public, key) == nil {
		t.Error("the API works with the keys of the worker")
	}
	if err := errors.Join(a.JobFiles.Copy(ctx, storage.Private, storage.Public, key), a.JobFiles.Delete(ctx, storage.Private, key)); err != nil {
		t.Errorf("the worker works with the keys of the API: %v", err)
	}
}

func TestAPIStartsWithoutTheStore(t *testing.T) {
	a := apptest.Start(t)
	if _, err := a.Files.Head(t.Context(), storage.Private, "x"); !errors.Is(err, storage.ErrUnreachable) {
		t.Error(err)
	}
	a.Browser().Send(200, "GET", "/v1/surahs/1", nil)
}
