package storage

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
)

// File is a file on the disk of this machine that was received to its end. It goes to the
// disk first, because its key may contain its fingerprint, because S3 has to know the
// length before the first byte, and so that a transfer that breaks off leaves nothing in
// the store.
type File struct {
	file   *os.File
	Size   int64
	SHA256 string // lower-case hex
}

// Receive reads r to its end, but no more than limit bytes. The caller closes the file.
func Receive(r io.Reader, limit int64) (*File, error) {
	tmp, err := os.CreateTemp("", "qp-file-*")
	if err != nil {
		return nil, fmt.Errorf("storage: receive: %w", err)
	}
	f := &File{file: tmp}
	hash := sha256.New()
	// One byte more tells a file of just this size from one that is larger.
	f.Size, err = io.Copy(io.MultiWriter(tmp, hash), io.LimitReader(r, limit+1))
	if err == nil && f.Size > limit {
		err = ErrTooLarge
	}
	if err != nil {
		return nil, errors.Join(fmt.Errorf("storage: receive: %w", err), f.Close())
	}
	f.SHA256 = hex.EncodeToString(hash.Sum(nil))
	return f, nil
}

// Path is where the file lies. The name is ours, never that of an upload.
func (f *File) Path() string { return f.file.Name() }

// Close removes the file.
func (f *File) Close() error {
	return errors.Join(f.file.Close(), os.Remove(f.file.Name()))
}
