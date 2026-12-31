import { expect, test } from 'vitest';
import { unpackMetricQuery } from './telemetry';

test('packed samples become the points of their series and share its attributes', () => {
  const base = { points: [], series: [], selectedSeries: ['a'], seriesTruncated: false, pointsTruncated: false, pointLimit: 1 };
  const stream = { metricName: 'm', metricType: 'histogram', attributes: { route: '/' }, temporality: 2, bucketBounds: [1] };
  const { points, ...rest } = unpackMetricQuery({
    ...base, streams: [{ metricName: 'other', metricType: 'gauge' }, stream],
    samples: [{ s: 1, t: '2027-01-01T00:00:00.000Z', v: 2, c: 3, sum: 6, start: 7, b: [1, 2] }, { s: 1, t: '2027-01-01T00:01:00.000Z', v: 0 }],
  });
  expect(rest).toEqual({ series: [], selectedSeries: ['a'], seriesTruncated: false, pointsTruncated: false, pointLimit: 1 });
  expect(points[0]).toEqual({ ...stream, id: 0, createdAt: '2027-01-01T00:00:00.000Z', value: 2, count: 3, total: 6, startTimeUnixNano: 7, bucketCounts: [1, 2] });
  expect(points[1].bucketBounds).toBeUndefined();
  expect(points[1].attributes).toBe(points[0].attributes);
  expect(unpackMetricQuery(base)).toEqual(base);
});
