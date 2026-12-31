//go:build integration

// Package storagetest gives tests the S3 server of development, with its buckets, keys
// and rights.
package storagetest

import (
	"context"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
	"time"

	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"

	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// server lives as long as the test program; testcontainers removes it after it.
var server = sync.OnceValues(func() (config.S3Config, error) {
	c := config.S3Config{
		Region: "auto", PathStyle: true, PrivateBucket: "qp-private", PublicBucket: "qp-public",
		AccessKey: "qp_requests", SecretKey: "qp_requests_dev",
		WorkerAccessKey: "qp_jobs", WorkerSecretKey: "qp_jobs_dev",
		SetupAccessKey: "qp_setup", SetupSecretKey: "qp_setup_dev",
	}
	_, here, _, _ := runtime.Caller(0)
	keys := filepath.Join(filepath.Dir(here), "../../../../../../infra/s3/dev.json")
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	s3, err := testcontainers.Run(ctx, "chrislusf/seaweedfs:4.59",
		testcontainers.WithCmd("mini", "-dir=/data", "-s3.config=/etc/seaweedfs/s3.json", "-s3.allowedOrigins="),
		testcontainers.WithExposedPorts("8333/tcp"),
		testcontainers.WithFiles(testcontainers.ContainerFile{HostFilePath: keys, ContainerFilePath: "/etc/seaweedfs/s3.json", FileMode: 0o644}),
		testcontainers.WithWaitStrategy(wait.ForHTTP("/healthz").WithPort("8333/tcp")),
	)
	if err != nil {
		return c, err
	}
	if c.Endpoint, err = s3.PortEndpoint(ctx, "8333/tcp", "http"); err != nil {
		return c, err
	}
	c.PublicURL = c.Endpoint + "/" + c.PublicBucket
	return c, storage.Setup(ctx, c)
})

// Config names the server and every set of keys. All tests of a package share the server
// and what lies in it: take keys of your own.
func Config(t *testing.T) config.S3Config {
	t.Helper()
	c, err := server()
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// Open is a store with the keys of a role.
func Open(t *testing.T, role storage.Role) *storage.Store {
	t.Helper()
	s, err := storage.New(&config.Config{S3: Config(t)}, role)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// Env sets what a program reads from its environment, for apptest.Start.
func Env(t *testing.T) {
	t.Helper()
	c := Config(t)
	for k, v := range map[string]string{
		"S3_ENDPOINT": c.Endpoint, "S3_REGION": c.Region, "S3_PATH_STYLE": "true",
		"S3_PRIVATE_BUCKET": c.PrivateBucket, "S3_PUBLIC_BUCKET": c.PublicBucket, "S3_PUBLIC_URL": c.PublicURL,
		"S3_ACCESS_KEY": c.AccessKey, "S3_SECRET_KEY": c.SecretKey,
		"S3_WORKER_ACCESS_KEY": c.WorkerAccessKey, "S3_WORKER_SECRET_KEY": c.WorkerSecretKey,
	} {
		t.Setenv(k, v)
	}
}
