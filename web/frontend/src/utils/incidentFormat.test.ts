import { describe, expect, it } from 'vitest';
import { formatDuration } from './incidentFormat';

describe('formatDuration', () => {
  it('uses at most two units and keeps a zero second unit', () => {
    expect([0, 59, 60, 3599, 3600, 3660, 86399, 86400, 90000].map(formatDuration))
      .toEqual(['0초', '59초', '1분', '59분', '1시간 0분', '1시간 1분', '23시간 59분', '1일 0시간', '1일 1시간']);
  });
});
