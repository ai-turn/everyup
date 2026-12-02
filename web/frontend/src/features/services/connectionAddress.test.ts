import { expect, test } from 'vitest';
import { connectionBaseUrl, validConnectionUrl } from './connectionAddress';

test('connection URLs resolve relative API paths and respect the configured external origin', () => {
  expect(connectionBaseUrl('', '/api/v1', 'https://monitor.example.org')).toBe('https://monitor.example.org');
  expect(connectionBaseUrl('https://external.example.org/everyup/', '/api/v1', 'https://internal.example.org')).toBe('https://external.example.org/everyup');
  expect(connectionBaseUrl('', 'https://api.example.org/api/v1', 'https://ui.example.org')).toBe('https://api.example.org');
  for (const url of ['/api/v1', 'http://localhost:3001', 'http://127.0.0.1', 'http://[::1]', 'https://user:secret@host.test', 'https://host.test/?key=secret', 'javascript:alert(1)']) {
    expect(validConnectionUrl(url), url).toBe(false);
  }
});
