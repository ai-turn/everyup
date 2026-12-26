import { describe, expect, it } from 'vitest';
import { APP_SETUPS, checkCommand, envText } from './appSetups';

const value = { name: 'orders-api', endpoint: 'https://monitor.example.com/api/v1/otlp', apiKey: 'test-key', signals: ['traces', 'logs', 'metrics'] };

describe('envText', () => {
  it('writes .env lines without quotes when every reader takes them as is', () => {
    expect(envText({ ...value, os: 'unix' }).split('\n')).toEqual([
      'OTEL_SERVICE_NAME=orders-api',
      'OTEL_EXPORTER_OTLP_ENDPOINT=https://monitor.example.com/api/v1/otlp',
      'OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf',
      'OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20test-key',
    ]);
  });

  it('quotes a name the shell would split or run', () => {
    expect(envText({ ...value, name: '주문 $(id)', os: 'unix' })).toContain("OTEL_SERVICE_NAME='주문 $(id)'");
    expect(envText({ ...value, name: "it's", os: 'unix' })).toContain("OTEL_SERVICE_NAME='its'");
  });

  it('writes PowerShell assignments and doubles every kind of single quote', () => {
    const env = envText({ ...value, name: "it's ’ok’", os: 'windows' });
    expect(env).toContain("$env:OTEL_SERVICE_NAME = 'it''s ’’ok’’'");
    expect(env).toContain("$env:OTEL_EXPORTER_OTLP_HEADERS = 'Authorization=Bearer%20test-key'");
  });

  it('turns off only the data types that were left out', () => {
    const lines = envText({ ...value, signals: ['logs'], os: 'unix' }).split('\n').slice(4);
    expect(lines).toEqual(['OTEL_TRACES_EXPORTER=none', 'OTEL_METRICS_EXPORTER=none']);
  });
});

it('checks the address with the real curl on Windows', () => {
  expect(checkCommand({ endpoint: value.endpoint, apiKey: 'test-key', signal: 'logs', os: 'windows' })).toBe(
    "curl.exe -i -X POST -H 'Authorization: Bearer test-key' https://monitor.example.com/api/v1/otlp/v1/logs");
  expect(checkCommand({ endpoint: value.endpoint, signal: 'logs', os: 'unix' })).toMatch(/^curl -i .*<API Key>/);
});

it('asks for the environment in every setup of an app', () => {
  for (const { key, steps, only } of APP_SETUPS) if (!only) expect(steps.filter(step => step.kind === 'env'), key).toHaveLength(1);
});
