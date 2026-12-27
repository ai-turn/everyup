# Automatic eBPF Observer

When you select API collection while installing the Docker Collector, the bundled Compose file starts
`everyup-ebpf` to collect real response times and traces for API requests. Your app code, Dockerfile
and app containers stay unchanged.

- **Native Linux host**: response times and traces are attributed to each container automatically.
- **Docker Desktop**: response times and traces may not be attributed to containers automatically. Use
  [app-side OpenTelemetry](./otel-instrumentation) there.

## Requirements and limits {#notes}

- You need an amd64 or arm64 server with Linux kernel 5.8 or newer (RHEL 8 or newer on RHEL-family servers) and BTF
  (`/sys/kernel/btf/vmlinux`).
- The server needs at least 600 MB of available memory at installation. Check the `available` column of `free -m`. The
  install command does not check this again on a server that already has the Observer.
- If a requirement is not met, the install command leaves out `everyup-ebpf`,
  installs everything else, and prints the reason at the end. On such a server, set up
  [header and body capture](./otel-instrumentation) or [connect the app directly through OpenTelemetry](./monitoring-setup#direct-otel)
  to see API requests. After upgrading the kernel or freeing memory, run the install command again.
- The Observer needs `privileged` and `pid: host`. The
  elevated Observer is kept separate from the regular Docker Collector. Remove it if that
  is not acceptable for your host; everything else keeps working.
- The Observer attaches only to programs in containers. It reads the Docker socket to find out which programs those are.
  To see the API requests of a systemd service that runs directly on the server,
  connect it with [automatic collection](./monitoring-setup#auto-collect).
- By default, the Observer does not collect query strings, headers, or bodies. If you need headers or bodies, use
  [app-side OpenTelemetry](./otel-instrumentation).
- A container that has just started or restarted may miss the requests of its first few seconds, until the Observer
  finds it.
- A Python app that serves HTTPS itself may have missing requests. Handle HTTPS in a proxy in front of the app, such as
  nginx, or [connect the app directly through OpenTelemetry](./monitoring-setup#direct-otel).
- An app may have missing HTTPS requests if its start script does some work first, such as waiting for a database, and
  then runs the app with `exec`. HTTP requests are still collected. Once the app is fully up, restart the Observer with
  `docker restart everyup-ebpf` to collect the HTTPS requests too. The problem can come back after you reboot the server
  or restart the app.
- An app may have all of its requests missing if it is started with `exec` by a Go program that contains an HTTP library
  and does some work first. Restarting the Observer once the app is fully up fixes this too.
- The Observer image is pinned to a tested release in the Compose file. Upgrade it only after
  checking that it works on your kernel and still attributes response times and traces to containers.

## How it works

The Docker Collector's access-log parser reads method, path, and status without extracting response
times. eBPF observes the processes in containers to build traces, and the Docker Collector attributes each span
to the matching container. The Observer discovers processes running in Docker containers, so you do not
need to configure application ports.

The Compose bundle starts an `everyup-ebpf` service using
[OpenTelemetry eBPF Instrumentation (OBI)](https://opentelemetry.io/docs/zero-code/obi/).
It captures real SERVER spans (method, path, status, **latency**) on the supported
runtimes, including Go and HTTPS. A span records one operation in a request's trace.

OBI sends spans to the Docker Collector's OTLP gateway, tagged
`everyup.source=ebpf`. The Docker Collector uses the container ID in each span to
find the container and sets the span's service name to the container's name. Spans it
cannot match are dropped
so they never appear as phantom services. Services covered by real spans stop
receiving synthetic access-log spans, so requests are not counted twice.

## Cross-service trace correlation {#correlation}

Collecting API spans and connecting calls across services into one distributed trace are separate
capabilities. The installer-generated bundle disables the advanced cross-service option by default.
To check both, open the **개요** (Overview) tab of the server with the Docker Collector and find the
**API 요청 자동 수집** (Automatic API request collection) step in **Docker Collector 설정 가이드** (Docker Collector
setup guide). Cross-service correlation appears there as **앱 간 트레이스 연결** (Trace correlation between apps). If
setup is complete and the guide is folded, select **설정 단계 보기** (Show setup steps).

The Collector's correlation diagnostic additionally checks whether the option is enabled, whether
Linux is 5.17 or newer, and the kernel Lockdown state. Passing these checks does not guarantee
correlation for every runtime.
