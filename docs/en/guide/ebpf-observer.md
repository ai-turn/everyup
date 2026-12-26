# Automatic eBPF Observer

When you select API collection while installing the Docker Collector, the bundled Compose file starts
`everyup-ebpf` to collect real response times and traces for API requests. Your app code, Dockerfile
and app containers stay unchanged.

- **Native Linux host**: response times and traces are attributed to each container automatically.
- **Docker Desktop**: the PID-translation limitation can prevent automatic service attribution. Use
  [app-side OpenTelemetry](./otel-instrumentation) there.

## Requirements and limits {#notes}

- You need an amd64 or arm64 server with Linux kernel 5.8 or newer (RHEL 9 or newer on RHEL-family servers) and BTF
  (`/sys/kernel/btf/vmlinux`). If the kernel or BTF requirement is not met, the install command leaves out `everyup-ebpf`,
  installs everything else, and prints the reason at the end. On such a server, set up
  [header and body capture](./otel-instrumentation) or [connect the app directly through OpenTelemetry](./monitoring-setup#direct-otel)
  to see API requests. After upgrading the kernel, run the install command again.
- On kernel 5.10 (Debian 11), API requests of Go apps are not collected automatically.
  [Connect the Go app directly through OpenTelemetry](./monitoring-setup#direct-otel) or upgrade to Debian 12 or newer. Apps in other languages are collected.
- A Go app built with Go 1.26 or newer and without symbols (`-ldflags="-s"`) can crash, because the Observer miscalculates its function addresses.
  Rebuild it without `-s`. `-w`, which only drops debug information, is fine.
- A Docker Desktop VM can meet the kernel requirements and still have the PID attribution limitation described above.
- The Observer needs `privileged` and `pid: host`. The
  elevated Observer is kept separate from the regular Docker Collector. Remove it if that
  is not acceptable for your host; everything else keeps working.
- By default, the Observer does not capture headers or bodies. If you need them, use
  [app-side OpenTelemetry](./otel-instrumentation).
- A service freshly (re)started may drop its first seconds of spans until the
  Collector's next PID refresh (one check interval).
- The Observer image is pinned to a tested release in the Compose file. Upgrade it only after
  checking that it works on your kernel and still matches PIDs to services.

## How it works

The Docker Collector's access-log parser reads method, path, and status without extracting response
times. eBPF observes host processes to build traces, and the Docker Collector attributes each span
to the matching container. The Observer discovers processes running in Docker/OCI containers, so you do not
need to configure application ports.

The Compose bundle starts an `everyup-ebpf` service using
[OpenTelemetry eBPF Instrumentation (OBI)](https://opentelemetry.io/docs/zero-code/obi/).
It captures real SERVER spans (method, path, status, **latency**) on the supported
runtimes, including Go and HTTPS. A span records one operation in a request's trace.

OBI sends spans to the Docker Collector's OTLP gateway, tagged
`everyup.source=ebpf`. The Collector maps each span to a service by the
instrumented process's PID (via Docker) and renames it accordingly. Spans it
cannot match, such as those from host processes, the Observer itself, or stale PIDs, are dropped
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
