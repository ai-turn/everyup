// 서버 자원을 보내는 OpenTelemetry Collector의 명령과 설정. 화면 없이 단위 테스트한다(collectorCommands.test.ts).

/** Linux 패키지와 Docker가 함께 쓰는 Collector 버전. 설치 스크립트(handlers/collector_install.sh)의 version과 같아야 한다. */
export const COLLECTOR_VERSION = '0.167.0';

/**
 * Linux 서버에 붙여 넣는 명령 하나. 키는 스크립트 앞에 붙여 표준 입력으로 넘긴다: 인자로 넘기면 sudo 기록과 프로세스 목록에 남는다.
 * 주소는 화면이 검사한 http(s) URL이고, 따옴표가 든 주소는 스크립트가 거절한다.
 */
export function packageInstallCommand(baseUrl: string, apiKey: string): string {
  const url = baseUrl.trim().replace(/\/+$/, '').replace(/'/g, '%27');
  return `{ echo "EVERYUP_API_KEY='${apiKey}'"; curl -fsSL '${url}/api/v1/collector/install.sh'; } | sudo sh -s -- '${url}'`;
}

/** Docker로 실행할 때의 설정 파일. 호스트의 /를 /hostfs로 읽어야 컨테이너가 아니라 호스트를 잰다. */
export function dockerCollectorConfig(endpoint: string, apiKey: string): string {
  return `receivers:
  host_metrics:
    root_path: /hostfs
    collection_interval: 30s
    scrapers:
      cpu:
        metrics:
          system.cpu.utilization:
            enabled: true
      load:
      memory:
      paging:
      filesystem:
        exclude_fs_types:
          match_type: strict
          fs_types: [squashfs, iso9660, erofs, udf]
      network:
exporters:
  otlp_http/everyup:
    endpoint: "${endpoint}"
    headers:
      Authorization: "Bearer ${apiKey}"
service:
  telemetry:
    metrics:
      level: none
  pipelines:
    metrics:
      receivers: [host_metrics]
      exporters: [otlp_http/everyup]`;
}

// --network host: /proc/net은 읽는 프로세스의 네트워크를 보여 주므로, 호스트 네트워크에 있어야 호스트 트래픽이 잡힌다.
export const DOCKER_RUN_COMMAND = [
  'docker run -d --name everyup-collector --restart unless-stopped \\',
  '  --network host \\',
  '  -v /:/hostfs:ro \\',
  '  -v "$PWD/otelcol-contrib.yaml:/etc/otelcol-contrib/config.yaml:ro" \\',
  `  otel/opentelemetry-collector-contrib:${COLLECTOR_VERSION}`,
].join('\n');
