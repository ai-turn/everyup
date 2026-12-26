# No Alpine version in the golang and node tags: Docker Hub stops updating "1.27-alpine3.23" once newer
# Alpine releases are out, and Dependabot only compares the digest of the same tag, so fixes stop arriving.
FROM --platform=$BUILDPLATFORM golang:1.27-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build

ARG TARGETOS=linux
ARG TARGETARCH

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal

# Release version the Collector reports to Web, passed by docker-publish.yml
ARG EVERYUP_VERSION=dev

# Keep the symbol table (no -s): without it OBI v0.7.1 miscalculates function addresses in Go 1.26+
# binaries and puts its probes in the middle of other functions, which crashes the process.
RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} \
    go build -ldflags="-w -X github.com/aiturn/everyup/agent/internal/agent.Version=${EVERYUP_VERSION}" -o /out/everyup-agent ./cmd/everyup-agent

# App-instrumentation bundle: Node auto-instrumentation + EveryUp register.js.
# Copied into a shared volume at agent startup so app containers can load it
# via NODE_OPTIONS without installing anything.
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS instrumentation-node
WORKDIR /bundle
COPY instrumentation/node/package.json instrumentation/node/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY instrumentation/node/register.js ./

# OTel Java agent: JAVA_TOOL_OPTIONS=-javaagent:... needs only this jar.
FROM --platform=$BUILDPLATFORM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS instrumentation-java
ARG OTEL_JAVAAGENT_VERSION=2.28.1
ARG OTEL_JAVAAGENT_SHA256=faa89bdeebf9b1f52be4a4374689176717b02a59df2d8f8b6eb9aa39f9292589
RUN wget -q -O /opentelemetry-javaagent.jar \
    "https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/download/v${OTEL_JAVAAGENT_VERSION}/opentelemetry-javaagent.jar" \
    && echo "${OTEL_JAVAAGENT_SHA256}  /opentelemetry-javaagent.jar" | sha256sum -c -

FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e

RUN adduser -D -H everyup \
    && mkdir -p /data /etc/everyup/generated /everyup-instrumentation \
    && chown -R everyup:everyup /data /etc/everyup /everyup-instrumentation

COPY --from=build /out/everyup-agent /usr/local/bin/everyup-agent
COPY --from=instrumentation-node /bundle /opt/everyup/instrumentation/node
COPY --from=instrumentation-java /opentelemetry-javaagent.jar /opt/everyup/instrumentation/java/opentelemetry-javaagent.jar

USER everyup

EXPOSE 4318

ENTRYPOINT ["everyup-agent"]
