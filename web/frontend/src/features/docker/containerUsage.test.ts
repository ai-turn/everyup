import { expect, test } from 'vitest';
import { cpuFigure, latest, memoryBasis, memoryFigure, memoryLimitText, nearLimit, usageCharts } from './containerUsage';

const MB = 1024 ** 2;
const nb = '\u00a0';

test('CPU is a share of every core of the server, or cores when their number is unknown', () => {
  expect(cpuFigure(0.17, 8)).toEqual({ value: '2.1', unit: '%' });
  expect(cpuFigure(0.4, 0)).toEqual({ value: '0.4', unit: '코어' });
  expect(cpuFigure(0.03, 0)).toEqual({ value: '0.03', unit: '코어' });
});

test('memory is written in MB below 1 GB, and next to the limit or the memory of the server', () => {
  expect(memoryFigure(982 * MB)).toEqual({ value: '982', unit: 'MB' });
  expect(memoryFigure(1023.8 * MB)).toEqual({ value: '1.0', unit: 'GB' });
  expect(memoryFigure(4.6 * 1024 * MB)).toEqual({ value: '4.6', unit: 'GB' });
  expect(memoryLimitText(1024 * MB)).toBe(`한도 1${nb}GB`);
  expect(memoryBasis(982 * MB, 1024 * MB, 16 * 1024 * MB)).toBe(`한도 1${nb}GB의 96%`);
  expect(memoryBasis(4.6 * 1024 * MB, undefined, 16 * 1024 * MB)).toBe('서버 메모리의 29%');
  expect(memoryBasis(982 * MB, undefined, 0)).toBeUndefined();
  expect([nearLimit(0.9 * 1024 * MB, 1024 * MB), nearLimit(0.89 * 1024 * MB, 1024 * MB), nearLimit(982 * MB)]).toEqual([true, false, false]);
});

test('the charts share one time axis, and a stopped container has no current value', () => {
  const now = 1_800_000_000_000;
  const usage = { cores: 8, memoryTotal: 16 * 1024 * MB, cpu: [[now - 120_000, 0.8]] as [number, number][], memory: [[now - 120_000, 512 * MB], [now, 600 * MB]] as [number, number][] };
  const [cpu, memory] = usageCharts(usage, { cpuLimit: 2, memoryLimit: 1024 * MB }, [{ t: now - 60_000, label: '재시작' }], '1h', now);
  expect(cpu.data).toBe(memory.data);
  expect(cpu.data).toEqual([{ t: now - 120_000, containerCpu: 10, containerMemory: 512 }, { t: now, containerMemory: 600 }]);
  expect([cpu.container?.limit?.value, memory.container?.limit?.value, memory.unit]).toEqual([25, 1024, 'MB']);
  expect(latest(usage.memory, now + 9 * 60_000)).toBe(600 * MB);
  expect(latest(usage.memory, now + 11 * 60_000)).toBeNull();
});
