import { describe, expect, it } from 'vitest';
import type { AgentServiceFlat, AlertRule, ContainerUsageLine, OtelMetricName } from '../../services/api';
import { metricIdentity } from './metricPresentation';
import { arrange, columnCount, gradeOf, mainCell, metricFigure, overviewCells, plotScale, restartMarks, sideCount, targetState, usageFigure, type Grade } from './metricOverview';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;
const metric = (metricName: string, extra: Partial<OtelMetricName> = {}) => ({ metricName, metricType: 'gauge', unit: '', ...extra }) as OtelMetricName;
const line = (now: number | null, values: (number | null)[] = [1, 1]): ContainerUsageLine => ({ now, avg: 1, max: 2, values }) as ContainerUsageLine;
const usage = { cpu: line(0.3), memory: line(974 * MiB) };
const cells = (metrics: OtelMetricName[], { pins = [], near = false, app = false }: { pins?: string[]; near?: boolean; /** 컨테이너가 아닌 앱. */ app?: boolean } = {}) =>
  overviewCells({ metrics, pins, usage: app ? undefined : usage, breached: item => Boolean(item.breached), memoryNear: near });
const names = (list: ReturnType<typeof cells>) => list.map(cell => cell.meta.metricName);
const rule = (over: Partial<AlertRule>) => ({ id: 'r', operator: 'gt', threshold: 1, severity: 'warning', ...over }) as AlertRule;
const unset = { rank: 0, label: '기준 미설정' } as never;

describe('which targets go on top', () => {
  it('ranks an outage over a breach over memory near its limit, and keeps the order among equals', () => {
    const grades = [3, 2, 1, 0, 1, 3].map((grade, i) => ({ id: i, grade: grade as Grade, cells: [1] }));
    const { panels, rows } = arrange(grades);
    expect(panels.map(item => item.id)).toEqual([3, 2]);
    // 셋째 문제부터는 줄이지만 정상보다 위다.
    expect(rows.map(item => item.id)).toEqual([4, 1, 0, 5]);
  });

  it('draws no panel when nothing is wrong', () => {
    const calm = { grade: 3 as Grade, cells: [1] };
    expect(arrange([calm, calm]).panels).toEqual([]);
    // 대상이 하나뿐이면 문제가 없어도 패널이다. 아직 메트릭이 없으면 줄이다.
    expect(arrange([calm])).toEqual({ panels: [calm], rows: [] });
    expect(arrange([{ ...calm, cells: [] }]).panels).toEqual([]);
  });

  it('grades a target by its worst cell', () => {
    const calm = cells([metric('queue.depth')]);
    expect(gradeOf(true, calm)).toBe(0);
    expect(gradeOf(false, cells([metric('queue.depth', { breached: true })], { near: true }))).toBe(1);
    expect(gradeOf(false, cells([], { near: true }))).toBe(2);
    expect(gradeOf(false, calm)).toBe(3);
  });
});

describe('cells of a target', () => {
  it('puts CPU and memory first, then pins, then the rest, and never drops a metric', () => {
    const metrics = [metric('app.a'), metric('app.b'), metric('queue.messages.pending'), metric('app.c'), metric('container.cpu.usage'), metric('container.memory.usage'), metric('container.cpu.throttled')];
    const list = cells(metrics, { pins: [metricIdentity(metrics[3])] });
    expect(names(list).slice(0, 3)).toEqual(['container.cpu.usage', 'container.memory.usage', 'app.c']);
    expect([...names(list)].sort()).toEqual(metrics.map(item => item.metricName).sort());
  });

  it('uses process.* for an app that is not a container', () => {
    const list = cells([metric('app.a'), metric('process.memory.usage'), metric('process.cpu.utilization')], { app: true });
    expect(names(list)).toEqual(['process.cpu.utilization', 'process.memory.usage', 'app.a']);
  });

  it('keeps a breached metric in its place', () => {
    const metrics = [metric('app.a'), metric('app.b')];
    expect(names(cells([metrics[0], { ...metrics[1], breached: true }]))).toEqual(names(cells(metrics)));
  });

  it('draws large the breached metric, then memory near its limit, then memory, then the first', () => {
    expect(mainCell(cells([metric('app.b', { breached: true })], { near: true }), 1)?.meta.metricName).toBe('app.b');
    expect(mainCell(cells([metric('app.b')], { near: true }), 2)).toMatchObject({ usage: 'memory', trouble: 'limit' });
    expect(mainCell(cells([metric('app.b')]), 3)?.usage).toBe('memory');
    expect(mainCell(cells([metric('app.a'), metric('app.b')], { app: true }), 3)?.meta.metricName).toBe('app.a');
  });

  it('draws the API response time large when nothing is wrong', () => {
    const http = metric('http.server.request.duration');
    expect(mainCell(cells([http]), 3)?.meta.metricName).toBe('http.server.request.duration');
    expect(mainCell(cells([metric('http.server.duration')], { app: true }), 3)?.meta.metricName).toBe('http.server.duration');
    // 나가는 요청의 시간은 API 응답 시간이 아니다.
    expect(mainCell(cells([metric('http.client.request.duration')]), 3)?.usage).toBe('memory');
    // 장애가 났으면 메모리, 문제가 있으면 그 메트릭이다.
    expect(mainCell(cells([http]), 0)?.usage).toBe('memory');
    expect(mainCell(cells([http, metric('app.b', { breached: true })]), 1)?.meta.metricName).toBe('app.b');
  });

  it('keeps up to four metrics beside the large chart and never leaves one alone below it', () => {
    expect([0, 1, 3, 4, 5, 9].map(sideCount)).toEqual([0, 1, 3, 4, 3, 3]);
  });

  it('gives every row the same number of columns, two to five', () => {
    expect([columnCount([1]), columnCount([2, 4]), columnCount([9, 2])]).toEqual([2, 4, 5]);
  });
});

describe('state of a row', () => {
  const service = (over: object) => ({ name: 'api', isActive: true, state: 'running', ...over }) as unknown as AgentServiceFlat;
  it('says an app without problems is healthy, and a recovered one recovered', () => {
    const now = new Date().toISOString();
    const health = { metrics: [metric('a', { lastAt: now, lastReceivedAt: now } as never)], checkedAt: now, freshnessSeconds: 300 } as never;
    expect(targetState({ health, active: true, recovered: false })).toMatchObject({ label: '정상' });
    expect(targetState({ health, active: true, recovered: true })).toMatchObject({ label: '복구' });
    expect(targetState({ health: null, active: true, recovered: false })).toBeUndefined();
  });
  it('shows a paused container as paused', () => {
    expect(targetState({ service: service({ silenced: true, isActive: false }), health: null, active: true, recovered: false })?.label).toBe('일시정지');
  });
});

describe('values and scales', () => {
  const base = { from: 0, step: 60_000, window: [0, 120_000] as [number, number], past: false, cores: 16, memoryTotal: 32 * GiB, rules: [] };

  it('shows memory against its limit in units of 1024', () => {
    const figure = usageFigure({ ...base, kind: 'memory', line: usage.memory, memoryLimit: GiB, trouble: 'limit' });
    expect([figure.value, figure.unit, figure.note?.replace(/\s/g, ' '), figure.attn]).toEqual(['974', 'MB', '한도 1 GB의 95%', true]);
    expect(figure.axis(4 * GiB).replace(/\s/, ' ')).toBe('4 GB');
    // 한도가 맨 위 눈금이다.
    expect(plotScale({ ...figure, peak: 974 * MiB }, 4)).toMatchObject({ ticks: [0, GiB / 2, GiB], limit: { value: GiB } });
    // 한도의 절반도 안 쓰면 선이 바닥에 붙지 않게 값에 맞춘다.
    expect(plotScale({ ...figure, peak: 100 * MiB }, 2)).toEqual({ ticks: expect.any(Array), yMax: 128 * MiB });
  });

  it('shows CPU as a share of the server, and the cores of the rule next to its line', () => {
    const figure = usageFigure({ ...base, kind: 'cpu', line: line(0.8), rules: [rule({ threshold: 0.64 })], trouble: 'breach' });
    expect([figure.value, figure.unit, figure.note]).toEqual(['5.0', '%', '기준 4% 초과']);
    expect(figure.rules[0]).toMatchObject({ rule: { threshold: 4 }, label: '기준 4% · 0.64코어' });
    expect(usageFigure({ ...base, cores: 0, kind: 'cpu', line: line(0.8) }).unit).toBe('코어');
  });

  it('shows the maximum of a past period for the value that broke, and the average otherwise', () => {
    const past = { ...base, past: true, kind: 'memory' as const, line: { ...line(null), avg: 200 * MiB, max: 950 * MiB }, memoryLimit: GiB };
    expect(usageFigure({ ...past, trouble: 'limit' })).toMatchObject({ value: '950', basis: '최대' });
    expect(usageFigure(past)).toMatchObject({ value: '200', basis: '평균' });
  });

  it('adds up the series of a counter and names the worst series of a gauge', () => {
    const point = (id: number, value: number, worker: string) => ({ id, metricName: 'm', metricType: 'gauge', value, attributes: { worker }, createdAt: new Date(60_000).toISOString() });
    const read = { data: { points: [point(1, 3, 'a'), point(2, 7, 'b')], series: [{}, {}] }, displayedWindow: { from: new Date(0).toISOString(), to: new Date(120_000).toISOString() } } as never;
    expect(metricFigure({ meta: metric('m'), read, rules: [], status: unset, now: 120_000 })).toMatchObject({ value: '7', note: 'b', labels: ['b', 'a'] });
    expect(metricFigure({ meta: metric('m', { metricType: 'sum' }), read, rules: [], status: unset, now: 120_000 })).toMatchObject({ value: '10', kind: '합계', peak: 10 });
  });

  it('labels only the first restart with the word and merges restarts that touch', () => {
    expect(restartMarks([50, 10, 10.5, 999], [0, 100], String)).toEqual([{ t: 10, label: '재시작 10' }, { t: 50, label: '50' }]);
  });
});

describe('a metric drawn large', () => {
  it('keeps every series on its own line instead of a total', () => {
    const at = (s: number) => new Date(s * 1000).toISOString();
    const points = ['a', 'b', 'c'].flatMap((worker, i) => [60, 120].map((s, j) => ({ id: i * 2 + j, metricName: 'm', metricType: 'sum', value: i + 1, attributes: { worker }, createdAt: at(s) })));
    const read = { data: { points, series: [] }, displayedWindow: { from: at(0), to: at(180) }, error: null, options: null } as never;
    const figure = metricFigure({ meta: metric('m', { metricType: 'sum' }), read, rules: [], status: unset, now: 180_000, whole: { mode: null } });
    expect(figure?.labels).toHaveLength(3);
  });
});
