package storage

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	smithy "github.com/aws/smithy-go"

	"github.com/apudiu/quranprism/api/internal/platform/config"
)

// The names of the keys in infra/s3/dev.json. A rule that names nobody forbids nothing,
// and no store says so: TestRights checks what comes out.
const requestsUser = "arn:aws:iam::000000000000:user/requests"

// Setup makes the two buckets of a development stack, who may do what in them, and who
// may read the public one from a page. It waits for the server, and may run again at any
// time. In production the
// buckets belong to the infrastructure, which has to come to the same (docs/RUNNING.md).
func Setup(ctx context.Context, c config.S3Config) error {
	s, err := newStore(c, c.SetupAccessKey, c.SetupSecretKey)
	if err != nil {
		return err
	}
	for {
		err := s.setup(ctx)
		if !errors.Is(err, ErrUnreachable) {
			return err
		}
		select {
		case <-ctx.Done():
			return err
		case <-time.After(500 * time.Millisecond):
		}
	}
}

func (s *Store) setup(ctx context.Context) error {
	private, public := s.buckets[Private], s.buckets[Public]
	for _, name := range s.buckets {
		_, err := s.client.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: &name})
		var api smithy.APIError
		if errors.As(err, &api) && (api.ErrorCode() == "BucketAlreadyOwnedByYou" || api.ErrorCode() == "BucketAlreadyExists") {
			continue
		}
		if err != nil {
			return s.failed(ctx, "create bucket", name, err)
		}
	}
	for name, policy := range map[string]string{
		private: statement("Deny", `{"AWS":"`+requestsUser+`"}`, "s3:DeleteObject", private),
		public:  statement("Allow", `"*"`, "s3:GetObject", public),
	} {
		if _, err := s.client.PutBucketPolicy(ctx, &s3.PutBucketPolicyInput{Bucket: &name, Policy: &policy}); err != nil {
			return s.failed(ctx, "set the policy of", name, err)
		}
	}
	// Any page may read the audio, by ranges too, as the player needs it.
	_, err := s.client.PutBucketCors(ctx, &s3.PutBucketCorsInput{Bucket: &public, CORSConfiguration: &types.CORSConfiguration{
		CORSRules: []types.CORSRule{{
			AllowedOrigins: []string{"*"},
			AllowedMethods: []string{"GET", "HEAD"},
			AllowedHeaders: []string{"Range"},
			ExposeHeaders:  []string{"Accept-Ranges", "Content-Length", "Content-Range", "ETag"},
			MaxAgeSeconds:  aws.Int32(24 * 60 * 60),
		}},
	}})
	return s.failed(ctx, "set the origins of", public, err)
}

func statement(effect, who, action, bucket string) string {
	return fmt.Sprintf(`{"Version":"2012-10-17","Statement":[{"Effect":%q,"Principal":%s,"Action":[%q],"Resource":["arn:aws:s3:::%s/*"]}]}`,
		effect, who, action, bucket)
}
