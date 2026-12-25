import { expect, it } from 'vitest';
import type { TeamUser } from '../services/api/users';
import { usersMock } from './users';

it('brings a user who never signed in back as 첫 로그인 전, not as invited', () => {
  usersMock('/users', 'POST', JSON.stringify({ name: '최수아', username: 'sua@example.com', role: 'viewer', method: 'password' }));
  const sua = () => (usersMock('/users', 'GET', null) as TeamUser[]).find((u) => u.username === 'sua@example.com')!;
  expect(sua().status).toBe('pending');
  usersMock(`/users/${sua().id}/disable`, 'POST', null);
  expect(sua().status).toBe('disabled');
  usersMock(`/users/${sua().id}/enable`, 'POST', null);
  expect(sua().status).toBe('pending');
});
