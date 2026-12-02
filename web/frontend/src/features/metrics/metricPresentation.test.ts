import { describe, expect, it } from 'vitest';
import { metricKind, metricTitle } from './metricPresentation';

describe('metric labels', () => {
  it('names the kind of value instead of the OTel type', () => {
    expect(['gauge', 'sum', 'histogram'].map(metricKind)).toEqual(['현재 값', '합계', '분포']);
    // An unknown type has no better word than its own name.
    expect(metricKind('summary')).toBe('summary');
  });

  it('titles a known metric and keeps an unknown name as is', () => {
    expect(metricTitle({ metricName: 'queue.messages.pending' })).toBe('대기 중인 메시지');
    expect(metricTitle({ metricName: 'custom.thing' })).toBe('custom.thing');
  });
});
