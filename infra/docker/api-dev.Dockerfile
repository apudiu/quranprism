# Development image for the qp binary: source is bind-mounted and `air` rebuilds on
# change. The production image is api.Dockerfile and shares nothing with this one on
# purpose: a dev image that could be deployed is one that somebody deploys.
FROM golang:1.27.5-alpine

# Pinned, not @latest: that resolves when the layer is built, so two machines run
# different ones without a word.
# ffmpeg is for the worker, in the version of api.Dockerfile.
RUN apk add --no-cache git "ffmpeg=~9.1" \
 && go install github.com/air-verse/air@v1.69.0

# git calls the bind-mounted source "dubious ownership", which breaks the version
# stamp and with it the build.
ENV GOFLAGS=-buildvcs=false

WORKDIR /src

# Source arrives at runtime through the bind mount.
COPY go.mod go.sum ./
RUN go mod download

EXPOSE 3000

CMD ["air", "-c", ".air.toml"]
