package storage

import (
	"crypto/md5" //nolint:gosec // see Receive
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

// File is a file on the disk of this machine that was received to its end. It goes to the
// disk first, because its key may contain its fingerprint, because S3 has to know the
// length before the first byte, and so that a transfer that breaks off leaves nothing in
// the store.
type File struct {
	file   *os.File
	Size   int64
	SHA256 string // lower-case hex
	md5    string // base64, for the store to compare
}

// Receive reads r to its end, but no more than limit bytes. The caller closes the file.
func Receive(r io.Reader, limit int64) (*File, error) {
	tmp, err := os.CreateTemp("", tempName)
	if err != nil {
		return nil, fmt.Errorf("storage: receive: %w", err)
	}
	f := &File{file: tmp}
	hash, sum := sha256.New(), md5.New()                                    //nolint:gosec // against accidents on the way, as S3 asks for it
	locked := syscall.Flock(int(tmp.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) // see sweep
	// One byte more tells a file of just this size from one that is larger.
	f.Size, err = io.Copy(io.MultiWriter(tmp, hash, sum), io.LimitReader(r, limit+1))
	if err == nil {
		err = locked
	}
	if err == nil && f.Size > limit {
		err = ErrTooLarge
	}
	if err != nil {
		return nil, errors.Join(fmt.Errorf("storage: receive: %w", err), f.Close())
	}
	f.SHA256, f.md5 = hex.EncodeToString(hash.Sum(nil)), base64.StdEncoding.EncodeToString(sum.Sum(nil))
	return f, nil
}

// Path is where the file lies. The name is ours, never that of an upload.
func (f *File) Path() string { return f.file.Name() }

// Close removes the file.
func (f *File) Close() error {
	return errors.Join(f.file.Close(), os.Remove(f.file.Name()))
}

const (
	tempName = "qp-file-*"
	// young files are left alone: theirs may be the moment before the lock.
	young = time.Minute
)

// sweep removes the files of processes that were killed. Whoever still works with one
// holds its lock, and the system lets go of that when a process ends in any way.
func sweep(dir string) (removed int, err error) {
	names, err := filepath.Glob(filepath.Join(dir, tempName))
	if err != nil {
		return 0, err
	}
	for _, name := range names {
		info, err := os.Lstat(name)
		if err != nil || !info.Mode().IsRegular() || time.Since(info.ModTime()) < young {
			continue
		}
		f, err := os.Open(name) //nolint:gosec // a name of ours
		if err != nil {
			continue // of another user
		}
		if syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) == nil && os.Remove(name) == nil {
			removed++
		}
		_ = f.Close()
	}
	return removed, nil
}
