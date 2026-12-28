# syntax=docker/dockerfile:1

# Two stages. The first has the Go compiler and the source; the second receives one file from
# it. What is not copied into the last stage is not in the image that is sent to the server:
# no compiler, no source, no shell.

ARG GO_VERSION=1.27.5

# --platform=$BUILDPLATFORM: this stage runs on the processor of the machine that builds, at
# full speed, whatever processor the image is for. Go compiles for another processor by
# itself (GOARCH below), so nothing has to be emulated.
FROM --platform=$BUILDPLATFORM golang:${GO_VERSION}-alpine AS build
WORKDIR /src

# The list of dependencies first, the source after. Docker reuses a step as long as what it
# copies has not changed, so the modules are downloaded again only when go.mod changes.
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

COPY . .

ARG TARGETOS
ARG TARGETARCH
ARG VERSION=dev
# CGO_ENABLED=0: no C code, so the program needs no system library and runs in an empty image.
# -trimpath removes the paths of the build machine from the binary; -s -w its debug tables.
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/server ./cmd/server \
    && mkdir -m 0700 /out/data

# Not part of the final image: built on request with --target test. It runs the tests with the
# very compiler that builds the binary, so the machine that deploys needs Docker and no Go.
FROM build AS test
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    go vet ./... && go test ./...

# scratch is the empty image: no files at all.
FROM scratch
COPY --from=build /out/server /server
# The folder of the database, owned by the user below. A new named volume mounted here takes
# its owner from this folder.
COPY --from=build --chown=65532:65532 /out/data /data

# A number, not a name: there is no /etc/passwd here to look a name up in. Any user that is
# not 0 (root) will do; 65532 is the one "nonroot" images use by convention.
USER 65532:65532

ENV POLLING_DB=/data/polling.db \
    POLLING_ADDR=0.0.0.0:8080
VOLUME /data
EXPOSE 8080

# The program is its own probe: there is no curl here to ask with.
HEALTHCHECK --interval=10s --timeout=4s --start-period=10s --retries=3 CMD ["/server", "healthcheck"]

ENTRYPOINT ["/server"]
CMD ["serve"]
