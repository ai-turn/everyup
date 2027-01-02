import { describe, expect, it } from 'vitest';
import { momentLinks, momentRange } from './moment';

const MIN = 60_000;
const noon = Date.parse('2027-01-02T12:00:00Z');

describe('the moment pinned on a chart', () => {
  const minutes = (range: string) => range.split('/').map((at) => (Date.parse(at) - noon) / MIN);

  it('opens five minutes on each side, or one point when a point is longer', () => {
    const now = noon + 600 * MIN;
    expect(minutes(momentRange(noon, MIN, now))).toEqual([-5, 5]);
    expect(minutes(momentRange(noon, 90 * MIN, now))).toEqual([-90, 90]);
  });

  it('never ends after now', () => {
    expect(minutes(momentRange(noon, MIN, noon + 2 * MIN))).toEqual([-5, 2]);
    expect(minutes(momentRange(noon, MIN, noon))).toEqual([-5, 0]);
  });

  it('carries that time in every link and leaves out what the target does not send', () => {
    const time = 'from=2027-01-02T11:55:00Z&to=2027-01-02T12:05:00Z';
    expect(momentLinks({ containers: '/c?sort=cpu', logs: '/l' }, momentRange(noon, MIN, noon + 600 * MIN))).toEqual([
      { label: '이 시각의 컨테이너 보기', to: `/c?sort=cpu&${time}` }, { label: '이 시각의 로그 보기', to: `/l?${time}` },
    ]);
    expect(momentLinks({}, '1h')).toEqual([]);
  });
});
