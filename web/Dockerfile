# =============================================================================
# EveryUp - Full-Stack Dockerfile
# Build context: repo root (for example: docker build -f web/Dockerfile .)
# Result: Single container; Go backend serves API + React SPA
# Supports: linux/amd64, linux/arm64
# =============================================================================

# -----------------------------------------------------------------------------
# Stage 1: Build React Frontend
# -----------------------------------------------------------------------------
# No Alpine version in the golang and node tags: Docker Hub stops updating "1.27-alpine3.23" once newer
# Alpine releases are out, and Dependabot only compares the digest of the same tag, so fixes stop arriving.
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS frontend

WORKDIR /build/frontend

# Enable corepack; the pnpm version is pinned via package.json's
# "packageManager" field so the image matches local dev exactly.
RUN corepack enable

# Copy lockfile + manifest first for layer caching
COPY web/frontend/package.json web/frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# Copy source and build
COPY web/frontend/ ./

# Production build: mock off, API served from same origin
ENV VITE_USE_MOCK=false
ENV VITE_API_BASE_URL=/api/v1

RUN pnpm run build

# -----------------------------------------------------------------------------
# Stage 2: Build Go Backend
# -----------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM golang:1.27-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS backend

ARG TARGETOS=linux
ARG TARGETARCH
ARG EVERYUP_AGENT_IMAGE=aiturn/everyup-agent:latest

WORKDIR /build/backend

# Copy go module files first for layer caching
COPY web/backend/go.mod web/backend/go.sum ./
RUN go mod download

# Copy source code
COPY web/backend/ ./

# Release version /api/v1/health reports, passed by docker-publish.yml
ARG EVERYUP_VERSION=dev

# Cross-compile for target platform
# CGO_ENABLED=0: pure Go SQLite driver (modernc.org/sqlite)
# Keep the symbol table (no -s): without it OBI v0.7.1 miscalculates function addresses in Go 1.26+
# binaries and puts its probes in the middle of other functions, which crashes the process.
RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} \
    go build -ldflags="-w -X github.com/aiturn/everyup/internal/api/handlers.defaultAgentImage=${EVERYUP_AGENT_IMAGE} -X github.com/aiturn/everyup/internal/api/handlers.Version=${EVERYUP_VERSION}" \
    -o server ./cmd/server

# -----------------------------------------------------------------------------
# Stage 3: Final minimal image
# -----------------------------------------------------------------------------
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e

# Essential packages only
RUN apk add --no-cache ca-certificates tzdata

# Non-root user for security
RUN addgroup -g 1000 monitoring && \
    adduser -u 1000 -G monitoring -s /bin/sh -D monitoring

WORKDIR /app

# Binary from backend build
COPY --from=backend /build/backend/server ./server

# Frontend static files → Go serves these from ./web/
COPY --from=frontend /build/frontend/dist ./web

# Default config (users can override via volume mount or env vars)
COPY web/backend/config.example.json ./config.json

# Data directory
RUN mkdir -p /app/data && chown -R monitoring:monitoring /app

USER monitoring

# Environment variables (override with docker run -e or compose environment)
ENV EVERYUP_SERVER_HOST=0.0.0.0
ENV EVERYUP_SERVER_PORT=3001
ENV EVERYUP_DATABASE_PATH=/app/data/monitoring.db
ENV TZ=UTC

EXPOSE 3001

# Persist database and config
VOLUME ["/app/data"]

# Not localhost: it resolves to ::1 first, where the server does not listen.
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider "http://127.0.0.1:${EVERYUP_SERVER_PORT:-3001}/api/v1/health" || exit 1

CMD ["./server"]
