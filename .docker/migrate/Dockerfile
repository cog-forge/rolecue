# syntax=docker/dockerfile:1
# Ships the API migrations so a one-off ECS task can run them. Build from the repository root:
#   docker build -f .docker/migrate/Dockerfile -t rolecue-migrate .
# golang-migrate is compiled here, with only the postgres driver and the current Go toolchain: the published
# migrate/migrate image fails the HIGH/CRITICAL image policy (old Alpine, old Go and drivers we never use).
FROM golang:1.27.5-trixie@sha256:523e75d7317f946a01ec5c2be132f9b54a7440a23c82cc1c05410652921e8001 AS build
ARG MIGRATE_VERSION=4.19.1
RUN CGO_ENABLED=0 go install -trimpath -ldflags="-s -w -X main.Version=${MIGRATE_VERSION}" -tags postgres \
    "github.com/golang-migrate/migrate/v4/cmd/migrate@v${MIGRATE_VERSION}"

FROM cgr.dev/chainguard/wolfi-base:latest@sha256:37b0731176b66bf79b928f00b7f0c650d18c633a862ac6b131eef58d2072e709
RUN apk add --no-cache --upgrade ca-certificates
COPY --from=build /go/bin/migrate /usr/local/bin/migrate
COPY api/migrations /migrations
# AWS RDS CA bundle for sslmode=verify-full&sslrootcert=/etc/ssl/certs/rds-global-bundle.pem (see .docker/certs/README.md).
COPY --chmod=0644 api/certs/rds-global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
# DATABASE_URL is expanded by the shell so it is not baked into the image or the task definition's command.
ENTRYPOINT ["/bin/sh", "-c", "exec migrate -path /migrations -database \"$DATABASE_URL\" up"]
USER 65532:65532
