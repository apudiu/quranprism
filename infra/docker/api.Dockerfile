# Production image of the qp binary: api, worker, scheduler, migrations and
# administration are its subcommands, so none can come from another commit.
#   docker build -f infra/docker/api.Dockerfile apps/api

# Runs on the machine that builds and compiles for the one that serves: no emulation.
FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine AS build

WORKDIR /src

COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

COPY . .

ARG TARGETOS
ARG TARGETARCH

RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build \
      -trimpath -buildvcs=false -ldflags "-s -w" \
      -o /out/qp ./cmd/qp

# By digest: with a floating base two builds of one commit are not the same image.
FROM chainguard/static:latest@sha256:9616212efb30553fb3426d2ce6dc82ff0c0199b209052683a76401331b654b80

COPY --from=build /out/qp /app/qp

USER 65532:65532
EXPOSE 3000

ENTRYPOINT ["/app/qp"]
CMD ["serve:api"]
