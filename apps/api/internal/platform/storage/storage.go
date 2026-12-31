// Package storage keeps files in two S3 buckets. Private holds everything that was ever
// added; Public holds copies of what listeners may get now. It speaks to AWS S3, to
// Cloudflare R2, and to SeaweedFS in development.
//
// A key is written once: Put and Copy never replace what is there (REC-10, ADM-10). A
// file has the same key in both buckets.
package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"iter"
	"mime"
	"net"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/aws/retry"
	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"

	"github.com/apudiu/quranprism/api/internal/platform/config"
)

// Bucket is one of the two.
type Bucket int

// Private needs a key or a signed address, Public is open to everybody.
const (
	Private Bucket = iota
	Public
)

// Role says whose set of keys a process works with. What serves requests may add to
// Private and read it, and can neither delete there nor write to Public.
type Role int

const (
	Requests Role = iota
	Jobs
)

// MaxSignedFor is how long S3 lets a signed address live.
const MaxSignedFor = 7 * 24 * time.Hour

// shaKey is the metadata that holds the fingerprint. The ETag is none everywhere.
const shaKey = "sha256"

// Object is what the store knows about a file.
type Object struct {
	Key         string
	Size        int64
	Modified    time.Time
	ContentType string // not in a List
	SHA256      string // not in a List; "" if something else than Put wrote it
}

// Store is safe for use by several goroutines.
type Store struct {
	client    *s3.Client
	signer    *s3.PresignClient
	buckets   [2]string
	publicURL string
	idle      time.Duration // the longest that nothing may arrive in the middle of a file
	time      func(bytes int64) time.Duration
}

const (
	firstAnswer = 30 * time.Second
	mostIdle    = 30 * time.Second
)

// New only builds the client: no process waits for the store when it starts, and none
// stops being ready without it. What needs it gets ErrUnreachable.
func New(cfg *config.Config, role Role) (*Store, error) {
	c := cfg.S3
	if role == Jobs {
		return newStore(c, c.WorkerAccessKey, c.WorkerSecretKey)
	}
	return newStore(c, c.AccessKey, c.SecretKey)
}

func newStore(c config.S3Config, accessKey, secretKey string) (*Store, error) {
	return build(c, accessKey, secretKey, firstAnswer)
}

func build(c config.S3Config, accessKey, secretKey string, answer time.Duration) (*Store, error) {
	if accessKey == "" || secretKey == "" || c.PrivateBucket == "" || c.PublicBucket == "" || c.PublicURL == "" {
		return nil, errors.New("storage: the buckets, S3_PUBLIC_URL and the keys of this process (S3_…) have to be set")
	}
	if c.PrivateBucket == c.PublicBucket {
		return nil, errors.New("storage: S3_PRIVATE_BUCKET and S3_PUBLIC_BUCKET are the same, which would publish everything")
	}
	client := s3.New(s3.Options{
		Region:       c.Region,
		BaseEndpoint: optional(c.Endpoint),
		UsePathStyle: c.PathStyle,
		Credentials:  credentials.NewStaticCredentialsProvider(accessKey, secretKey, ""),
		// S3 and R2 do not know the same of the newer checksums, and over HTTPS the
		// signature does not cover the body. So Put sends Content-MD5, which every store
		// has to compare.
		RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
		ResponseChecksumValidation: aws.ResponseChecksumValidationWhenRequired,
		Retryer: retry.NewStandard(func(o *retry.StandardOptions) {
			o.MaxAttempts, o.MaxBackoff = 3, 2*time.Second
		}),
		HTTPClient: awshttp.NewBuildableClient().
			WithDialerOptions(func(d *net.Dialer) { d.Timeout = 3 * time.Second }).
			WithTransportOptions(func(t *http.Transport) { t.ResponseHeaderTimeout = answer }),
	})
	// An address is signed together with its host, and a browser may know the store by
	// another one than we do.
	signer := s3.NewPresignClient(client, func(o *s3.PresignOptions) {
		if c.BrowserEndpoint != "" {
			o.ClientOptions = append(o.ClientOptions, func(o *s3.Options) { o.BaseEndpoint = &c.BrowserEndpoint })
		}
	})
	return &Store{
		client: client, signer: signer,
		buckets:   [2]string{Private: c.PrivateBucket, Public: c.PublicBucket},
		publicURL: strings.TrimRight(c.PublicURL, "/"),
		idle:      mostIdle, time: timeFor,
	}, nil
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// PutOptions are kept with the file, and go with it when it is copied.
type PutOptions struct {
	ContentType  string
	CacheControl string
}

// Put stores a file whole or not at all. The same content at the same key is no error, so
// that a job can run twice; other content is ErrExists.
func (s *Store) Put(ctx context.Context, b Bucket, key string, f *File, o PutOptions) error {
	if err := checkKey(key); err != nil {
		return err
	}
	for range 3 {
		limited, cancel := context.WithTimeout(ctx, s.time(f.Size))
		_, err := s.client.PutObject(limited, &s3.PutObjectInput{
			Bucket: &s.buckets[b], Key: &key,
			// A reader of its own: the client reads it again when it tries again.
			Body: io.NewSectionReader(f.file, 0, f.Size), ContentLength: &f.Size,
			ContentType: optional(o.ContentType), CacheControl: optional(o.CacheControl),
			ContentMD5:  &f.md5,
			Metadata:    map[string]string{shaKey: f.SHA256},
			IfNoneMatch: aws.String("*"),
		})
		cancel()
		if err == nil {
			return nil
		}
		if !taken(err) {
			return s.failed(ctx, "put", key, err)
		}
		// Somebody was first: another process, or our own attempt whose answer got lost.
		there, err := s.Head(ctx, b, key)
		if err == nil {
			return same(there, f.SHA256)
		}
		if !errors.Is(err, ErrNotFound) {
			return err
		}
		// Theirs did not come to an end. Try again.
	}
	return fmt.Errorf("storage: put %s: others keep writing it: %w", key, ErrUnreachable)
}

func same(there Object, sha string) error {
	if sha == "" || there.SHA256 != sha {
		return fmt.Errorf("storage: %s: %w", there.Key, ErrExists)
	}
	return nil
}

// Get streams a file, which the caller closes. The stream lasts as long as ctx allows, but
// fails when nothing arrives for half a minute.
func (s *Store) Get(ctx context.Context, b Bucket, key string) (io.ReadCloser, Object, error) {
	if err := checkKey(key); err != nil {
		return nil, Object{}, err
	}
	reading, cancel := context.WithCancel(ctx)
	out, err := s.client.GetObject(reading, &s3.GetObjectInput{Bucket: &s.buckets[b], Key: &key})
	if err != nil {
		cancel()
		return nil, Object{}, s.failed(ctx, "get", key, err)
	}
	return &body{out.Body, ctx, cancel, s.idle}, object(key, out.ContentLength, out.LastModified, out.ContentType, out.Metadata), nil
}

// Fetch brings a file to the disk of this machine, for programs that need one there. What
// arrives has to be what was put.
func (s *Store) Fetch(ctx context.Context, b Bucket, key string, limit int64) (*File, error) {
	r, there, err := s.Get(ctx, b, key)
	if err != nil {
		return nil, err
	}
	defer func() { _ = r.Close() }()
	f, err := Receive(r, limit)
	if err != nil {
		return nil, err
	}
	if there.SHA256 != "" && there.SHA256 != f.SHA256 {
		return nil, errors.Join(fmt.Errorf("storage: %s is not what was stored: %s, want %s", key, f.SHA256, there.SHA256), f.Close())
	}
	return f, nil
}

// Head says what is known about a file.
func (s *Store) Head(ctx context.Context, b Bucket, key string) (Object, error) {
	if err := checkKey(key); err != nil {
		return Object{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, s.time(0))
	defer cancel()
	out, err := s.client.HeadObject(ctx, &s3.HeadObjectInput{Bucket: &s.buckets[b], Key: &key})
	if err == nil {
		return object(key, out.ContentLength, out.LastModified, out.ContentType, out.Metadata), nil
	}
	err = s.failed(ctx, "head", key, err)
	if errors.Is(err, ErrNotFound) {
		// The answer to HEAD has no body, so a missing bucket looks like a missing file.
		if _, err := s.client.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: &s.buckets[b]}); err != nil {
			return Object{}, fmt.Errorf("storage: bucket %s: %w", s.buckets[b], withoutNotFound(s.failed(ctx, "head", "", err)))
		}
	}
	return Object{}, err
}

// Copy brings a file with everything known about it into another bucket, under the same
// key. The bytes do not pass through here. It may run twice.
func (s *Store) Copy(ctx context.Context, from, to Bucket, key string) error {
	src, err := s.Head(ctx, from, key)
	if err != nil {
		return err
	}
	// Not every store knows a condition for the target of a copy.
	switch there, err := s.Head(ctx, to, key); {
	case err == nil:
		return same(there, src.SHA256)
	case !errors.Is(err, ErrNotFound):
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, s.time(src.Size))
	defer cancel()
	_, err = s.client.CopyObject(ctx, &s3.CopyObjectInput{
		Bucket: &s.buckets[to], Key: &key,
		CopySource: aws.String(s.buckets[from] + "/" + escape(key)),
	})
	if err != nil {
		return s.failed(ctx, "copy", key, err)
	}
	return nil
}

// List goes through all files whose keys begin with prefix, in the order of the keys. It
// ends after the first error.
func (s *Store) List(ctx context.Context, b Bucket, prefix string) iter.Seq2[Object, error] {
	return func(yield func(Object, error) bool) {
		pages := s3.NewListObjectsV2Paginator(s.client, &s3.ListObjectsV2Input{Bucket: &s.buckets[b], Prefix: &prefix})
		for pages.HasMorePages() {
			page, err := s.page(ctx, pages)
			if err != nil {
				yield(Object{}, s.failed(ctx, "list", prefix, err))
				return
			}
			for _, o := range page.Contents {
				if !yield(object(aws.ToString(o.Key), o.Size, o.LastModified, nil, nil), nil) {
					return
				}
			}
		}
	}
}

func (s *Store) page(ctx context.Context, pages *s3.ListObjectsV2Paginator) (*s3.ListObjectsV2Output, error) {
	ctx, cancel := context.WithTimeout(ctx, s.time(0))
	defer cancel()
	return pages.NextPage(ctx)
}

// Delete removes a file. One that is not there is no error.
func (s *Store) Delete(ctx context.Context, b Bucket, key string) error {
	if err := checkKey(key); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, s.time(0))
	defer cancel()
	_, err := s.client.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: &s.buckets[b], Key: &key})
	if err = s.failed(ctx, "delete", key, err); errors.Is(err, ErrNotFound) {
		return nil
	}
	return err
}

// SignedURL is an address in Private that works without a key until it ends. Whoever has
// it can read the file, so it belongs into no log. It is made without asking the store,
// also for a file that is not there. With a name in download, a browser saves the file under
// it and never shows it as a page.
func (s *Store) SignedURL(ctx context.Context, key string, valid time.Duration, download string) (string, error) {
	if err := checkKey(key); err != nil {
		return "", err
	}
	if valid < time.Second || valid > MaxSignedFor {
		return "", fmt.Errorf("storage: a signed address cannot be valid for %s", valid)
	}
	get := &s3.GetObjectInput{Bucket: &s.buckets[Private], Key: &key}
	if download != "" {
		get.ResponseContentDisposition = aws.String(mime.FormatMediaType("attachment", map[string]string{"filename": download}))
	}
	req, err := s.signer.PresignGetObject(ctx, get, s3.WithPresignExpires(valid))
	if err != nil {
		return "", fmt.Errorf("storage: sign %s: %w", key, err)
	}
	return req.URL, nil
}

// PublicURL is the lasting address of a file in Public.
func (s *Store) PublicURL(key string) string { return s.publicURL + "/" + escape(key) }

func escape(key string) string {
	parts := strings.Split(key, "/")
	for i, p := range parts {
		// S3 takes a plus for a blank, also in a path.
		parts[i] = strings.ReplaceAll(url.PathEscape(p), "+", "%2B")
	}
	return strings.Join(parts, "/")
}

// checkKey refuses what stores read differently.
func checkKey(key string) error {
	if key == "" || len(key) > 1024 || path.Clean("/"+key) != "/"+key || strings.ContainsFunc(key, func(r rune) bool { return r < ' ' || r == 0x7f || r == '\\' || r == '\uFFFD' }) {
		return fmt.Errorf("storage: %q is no key", key)
	}
	return nil
}

// timeFor is the longest that an exchange may take: for what is slower than 256 KB a
// second, something is wrong. Without an end a store that hangs would hold a job for good.
func timeFor(bytes int64) time.Duration {
	return time.Minute + time.Duration(bytes>>18)*time.Second
}

func object(key string, size *int64, modified *time.Time, contentType *string, meta map[string]string) Object {
	return Object{Key: key, Size: aws.ToInt64(size), Modified: aws.ToTime(modified), ContentType: aws.ToString(contentType), SHA256: meta[shaKey]}
}
