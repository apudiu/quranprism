# Production images of the qp binary: api, worker, scheduler, migrations and
# administration are its subcommands, so none can come from another commit.
#   docker build -f infra/docker/api.Dockerfile apps/api
#   docker build -f infra/docker/api.Dockerfile --target worker apps/api   # with ffmpeg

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

# The worker measures audio with ffmpeg. Alpine keeps no older versions: when 9.1 is gone
# from it, this stops building, and somebody looks at the numbers of the next one first.
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS worker

RUN apk add --no-cache "ffmpeg=~9.1"

COPY --from=build /out/qp /app/qp

USER 65532:65532

ENTRYPOINT ["/app/qp"]
CMD ["serve:worker"]

# By digest: with a floating base two builds of one commit are not the same image.
FROM chainguard/static:latest@sha256:9616212efb30553fb3426d2ce6dc82ff0c0199b209052683a76401331b654b80

COPY --from=build /out/qp /app/qp

USER 65532:65532
EXPOSE 3000

ENTRYPOINT ["/app/qp"]
CMD ["serve:api"]
