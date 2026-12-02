import { describe, expect, it } from 'vitest';
import { loginRedirect, safeReturnPath } from './loginReturn';

describe('loginRedirect', () => {
  it('keeps the alert link with its query', () => {
    expect(loginRedirect('/incidents/12', '?ack=1', '/')).toBe('/login?from=%2Fincidents%2F12%3Fack%3D1');
  });
  it('drops the basename so the router does not add it twice', () => {
    expect(loginRedirect('/everyup/incidents/b-5', '?ack=1', '/everyup/')).toBe('/login?from=%2Fincidents%2Fb-5%3Fack%3D1');
  });
  it('needs no return for the home page or the login page itself', () => {
    expect(loginRedirect('/', '', '/')).toBe('/login');
    expect(loginRedirect('/login', '?from=%2Fx', '/')).toBe('/login');
  });
});

describe('safeReturnPath', () => {
  it('accepts app paths only', () => {
    expect(safeReturnPath('/incidents/12?ack=1')).toBe('/incidents/12?ack=1');
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', '', null, undefined]) expect(safeReturnPath(bad)).toBe('/');
  });
});
