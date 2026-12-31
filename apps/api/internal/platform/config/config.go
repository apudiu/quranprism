// Package config loads typed runtime configuration from the process
// environment. Every other platform package depends on Config; nothing in
// internal/modules touches env vars directly. New configurable values
// should be added here with a sensible default for local dev and a
// `,required` tag where there is no safe fallback.
package config

import (
	"fmt"
	"time"

	"github.com/caarlos0/env/v11"
)

type Config struct {
	App     AppConfig
	HTTP    HTTPConfig
	DB      DBConfig
	Redis   RedisConfig
	NATS    NATSConfig
	JWT     JWTConfig
	Mailer  MailerConfig
	S3      S3Config
	Catalog CatalogConfig
}

// AppConfig — environment selector and the user-facing base URL used when
// constructing links inside emails (verify, password reset, etc).
type AppConfig struct {
	Env     string `env:"APP_ENV"      envDefault:"development"`
	BaseURL string `env:"APP_BASE_URL" envDefault:"http://localhost:3002"`
}

// Origins are the browser origins that may call the API: the web app, and the
// others that CORS_ORIGINS names, such as the admin app.
func (c Config) Origins() []string { return append([]string{c.App.BaseURL}, c.HTTP.CORSOrigins...) }

// IsProduction decides about the format of the log and whether the API document is served.
func (a AppConfig) IsProduction() bool { return a.Env == "production" }

// IsDevelopment is true only on a developer's machine, where there is no https.
func (a AppConfig) IsDevelopment() bool { return a.Env == "development" }

type HTTPConfig struct {
	Port int `env:"PORT" envDefault:"3000"`
	// CORSOrigins are origins besides APP_BASE_URL, separated by commas.
	CORSOrigins []string `env:"CORS_ORIGINS" envSeparator:","`
	// ClientIPHeader is the header in which the proxy in front puts the address of
	// the caller. Only for a proxy that overwrites it; see middleware.RecordClient.
	ClientIPHeader string `env:"CLIENT_IP_HEADER"`
}

type DBConfig struct {
	URL string `env:"DATABASE_URL,required"`
}

type RedisConfig struct {
	URL string `env:"REDIS_URL,required"`
}

type NATSConfig struct {
	URL string `env:"NATS_URL,required"`
}

// JWTConfig holds the access-token signing secret(s) and TTLs.
//
// Secrets is a rotating list: position 0 is the current signing secret;
// later entries are accepted on verify but never produce new tokens. To
// rotate, prepend a new value and keep the old one around long enough for
// every issued token to expire (AccessTTL).
type JWTConfig struct {
	Secrets    []string      `env:"JWT_SECRETS,required" envSeparator:","`
	AccessTTL  time.Duration `env:"JWT_ACCESS_TTL"       envDefault:"15m"`
	RefreshTTL time.Duration `env:"JWT_REFRESH_TTL"      envDefault:"720h"`
}

// MailerConfig — SMTP connection details. Same envelope works for the
// dev Mailpit container (plain, no auth) and for AWS SES SMTP in prod
// (TLS + STARTTLS auth) by toggling User / Password / TLSPolicy.
type MailerConfig struct {
	SMTPHost  string `env:"SMTP_HOST"     envDefault:"localhost"`
	SMTPPort  int    `env:"SMTP_PORT"     envDefault:"1025"`
	User      string `env:"SMTP_USER"     envDefault:""`
	Password  string `env:"SMTP_PASSWORD" envDefault:""`
	TLSPolicy string `env:"SMTP_TLS"      envDefault:"none"` // none | opportunistic | mandatory
	From      string `env:"MAILER_FROM,required"`
}

// S3Config names the two buckets and how to reach them. Nothing here is required when a
// program starts: storage.New says what is missing to those that need it.
type S3Config struct {
	// Endpoint is empty for AWS. For R2: https://<account>.r2.cloudflarestorage.com, with
	// the region "auto".
	Endpoint string `env:"S3_ENDPOINT"`
	Region   string `env:"S3_REGION" envDefault:"auto"`
	// PathStyle puts the bucket into the path and not into the name of the host.
	PathStyle bool `env:"S3_PATH_STYLE"`
	// BrowserEndpoint is where browsers reach the store, for signed addresses, if that is
	// another address than Endpoint.
	BrowserEndpoint string `env:"S3_BROWSER_ENDPOINT"`

	PrivateBucket string `env:"S3_PRIVATE_BUCKET"`
	PublicBucket  string `env:"S3_PUBLIC_BUCKET"`
	// PublicURL is the address of the public bucket for listeners, usually that of the CDN.
	PublicURL string `env:"S3_PUBLIC_URL"`

	// What serves requests has keys that cannot delete from the private bucket. A process
	// needs only its own pair.
	AccessKey       string `env:"S3_ACCESS_KEY"`
	SecretKey       string `env:"S3_SECRET_KEY"`
	WorkerAccessKey string `env:"S3_WORKER_ACCESS_KEY"`
	WorkerSecretKey string `env:"S3_WORKER_SECRET_KEY"`
	// The keys of storage:setup, which makes the buckets of a development stack.
	SetupAccessKey string `env:"S3_SETUP_ACCESS_KEY"`
	SetupSecretKey string `env:"S3_SETUP_SECRET_KEY"`
}

// What an installation shows: only what is published, or also what waits for a permission
// and is seen by rights holders with an access link (SRC-16).
const (
	CatalogPublic = "public"
	CatalogDemo   = "demo"
)

// CatalogConfig has to say what the database says, which keeps the mode it was made with.
type CatalogConfig struct {
	Mode string `env:"CATALOG_MODE" envDefault:"public"`
}

// Check refuses a mode that there is not.
func (c CatalogConfig) Check() error {
	if c.Mode != CatalogPublic && c.Mode != CatalogDemo {
		return fmt.Errorf("config: CATALOG_MODE is %q, and has to be %q or %q", c.Mode, CatalogPublic, CatalogDemo)
	}
	return nil
}

// Load reads and validates the Config from the environment. Returned errors
// describe the first missing/invalid field; fail fast at startup.
func Load() (*Config, error) {
	var cfg Config
	if err := env.Parse(&cfg); err != nil {
		return nil, fmt.Errorf("config: %w", err)
	}
	if len(cfg.JWT.Secrets) == 0 || cfg.JWT.Secrets[0] == "" {
		return nil, fmt.Errorf("config: JWT_SECRETS must contain at least one non-empty secret")
	}
	if err := cfg.Catalog.Check(); err != nil {
		return nil, err
	}
	return &cfg, nil
}
