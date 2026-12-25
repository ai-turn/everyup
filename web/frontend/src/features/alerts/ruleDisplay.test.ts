import { describe, expect, it } from 'vitest';
import type { AgentServiceFlat, AlertRule, ConnectedAgent, Server } from '../../services/api';
import {
  alertTargetName, categoryChipOptions, compactTrigger, containerLabel, directTargetLabel, evaluationSummary,
  compareRuleStatus, historyStatus, joinTargetParts, ruleCategory, ruleOfAlert, summarize, targetParts, type TargetNames,
} from './ruleDisplay';

const rule = (patch: Partial<AlertRule>): AlertRule => ({
  id: '1', name: 'r', type: 'resource', metric: 'cpu', operator: 'gt', threshold: 80, duration: 5, severity: 'warning',
  isEnabled: true, isSystem: false, cooldown: 300, channelIds: [], createdAt: '', updatedAt: '', ...patch,
});

const server = (id: string, name: string) => ({ id, name }) as Server;
const agent = (id: string, serverId?: string) => ({ id, name: `agent-${id}`, serverId }) as ConnectedAgent;
const container = (agentId: string, key: string) => ({ agentId, key, name: key, agentName: `agent-${agentId}` }) as AgentServiceFlat;

const names = (patch: Partial<TargetNames> = {}): TargetNames => ({
  agentServices: [], agents: [], directServices: [], infrastructureResources: [], uptimeMonitors: [], servers: [], complete: true, ...patch,
});

describe('target labels', () => {
  it('prefixes the server, unless the target is named after it', () => {
    const servers = [server('s1', 'prod')];
    expect(directTargetLabel({ name: 'api', serverId: 's1' }, servers)).toBe('prod / api');
    expect(directTargetLabel({ name: 'prod', serverId: 's1' }, servers)).toBe('prod');
    expect(directTargetLabel({ name: 'api', serverId: 'gone' }, servers)).toBe('api');
  });

  it('names a container by the server its collector belongs to', () => {
    const servers = [server('s1', 'prod'), server('a2', 'docker-host')];
    expect(containerLabel(container('a1', 'web'), [agent('a1', 's1')], servers)).toBe('prod / web');
    // A Docker server shares its collector's id (ADR 0012).
    expect(containerLabel(container('a2', 'web'), [], servers)).toBe('docker-host / web');
    expect(containerLabel(container('a3', 'web'), [], servers)).toBe('agent-a3 / web');
  });

  it('says a target was deleted only when every name list loaded', () => {
    const r = rule({ type: 'service', metric: 'http_status', serviceId: 'svc-9' });
    expect(targetParts(r, names())).toEqual({ label: '삭제된 대상', missingId: 'svc-9' });
    expect(targetParts(r, names({ complete: false }))).toEqual({ label: '이름을 불러오지 못한 대상', missingId: 'svc-9' });
    expect(joinTargetParts(targetParts(r, names()))).toBe('삭제된 대상 (svc-9)');
  });

  it('labels rules without a target by what they watch', () => {
    expect(targetParts(rule({ type: 'service', metric: 'otel_metric' }), names()).label).toBe('모든 대상');
    expect(targetParts(rule({ type: 'service', metric: 'http_status' }), names()).label).toBe('전체 업타임 대상');
    expect(targetParts(rule({ type: 'log', metric: 'log_level' }), names()).label).toBe('로그를 보내는 모든 대상');
    expect(targetParts(rule({}), names()).label).toBe('전체 인프라');
    expect(targetParts(rule({ isSystem: true }), names()).label).toBe('EveryUp');
    expect(targetParts(rule({ metric: 'no_report' }), names()).label).toBe('모든 서버');
    expect(targetParts(rule({ type: 'service', metric: 'container_down' }), names()).label).toBe('모든 컨테이너');
  });

  it('names the one target an alert of a rule without a target was about', () => {
    const all = rule({ type: 'service', metric: 'container_down' });
    const known = names({ agentServices: [container('a1', 'shop:web')], agents: [agent('a1', 's1')], servers: [server('s1', 'prod')] });
    expect(targetParts(ruleOfAlert(all, { serviceId: 'a1/shop:web' })!, known).label).toBe('prod / shop:web');
    expect(ruleOfAlert(all, { serviceId: 'mon' })).toMatchObject({ serviceId: 'mon' });
    expect(ruleOfAlert(rule({}), { hostId: 'h' })).toMatchObject({ agentId: 'h' });
    expect(ruleOfAlert(rule({ agentId: 'h' }), { hostId: 'h' })).toBeUndefined();
    expect(ruleOfAlert(all, {})).toBeUndefined();
  });

  it('writes the condition of an outage rule without an operator or a threshold', () => {
    expect(compactTrigger(rule({ metric: 'no_report', operator: 'gte', threshold: 1 }))).toMatch(/^보고 끊김.*5분 지속$/);
    expect(compactTrigger(rule({ type: 'service', metric: 'container_down', operator: 'gte', threshold: 1, duration: 3 }))).toMatch(/^컨테이너 중지.*3회 연속$/);
  });

  it('names a filter row for a missing container by its key', () => {
    expect(alertTargetName({ kind: 'agent', agentId: 'a1', serviceKey: 'web' }, names())).toBe('삭제된 대상 (web)');
  });
});

describe('ruleCategory', () => {
  it('separates metric rules from uptime rules and puts system rules first', () => {
    expect(ruleCategory(rule({ type: 'service', metric: 'otel_metric' }))).toBe('metric');
    expect(ruleCategory(rule({ type: 'service', metric: 'http_status' }))).toBe('endpoint');
    expect(ruleCategory(rule({ type: 'service', metric: 'otel_metric', isSystem: true }))).toBe('system');
  });

  it('keeps a chip for every category, even empty ones', () => {
    const chips = categoryChipOptions([rule({ type: 'log', metric: 'log_level' })]);
    expect(chips.map(c => c.value)).toEqual(['endpoint', 'request', 'log', 'metric', 'resource', 'system']);
    expect(chips.find(c => c.value === 'log')?.count).toBe(1);
    expect(chips.find(c => c.value === 'resource')?.count).toBe(0);
  });
});

describe('condition text', () => {
  it('writes log levels by name', () => {
    expect(compactTrigger(rule({ type: 'log', metric: 'log_level', operator: 'eq', threshold: 4 }))).toBe('error 로그\u00a0·\u00a0수신 즉시');
    expect(compactTrigger(rule({ type: 'log', metric: 'log_level', operator: 'gte', threshold: 3 }))).toBe('warn 이상\u00a0·\u00a0수신 즉시');
  });

  it('adds the unit that belongs to the metric', () => {
    expect(compactTrigger(rule({ type: 'service', metric: 'response_time', threshold: 3000, duration: 2 }))).toBe('응답 시간 3000\u00a0ms 초과\u00a0·\u00a02회 연속');
    expect(compactTrigger(rule({ threshold: 80, duration: 120 }))).toBe('CPU 80% 초과\u00a0·\u00a02시간 지속');
    expect(compactTrigger(rule({ type: 'service', metric: 'otel_metric', metricName: 'q', operator: 'lte', threshold: 5 }))).toBe('q <= 5\u00a0·\u00a0수신 즉시');
  });

  it('rounds durations up to hours only when they divide evenly', () => {
    expect(compactTrigger(rule({ type: 'request', metric: 'error_rate', duration: 90 }))).toBe('오류율 80% 초과\u00a0·\u00a0최근 90분');
    // 용어는 DESIGN.md §2.7: 오류(에러 아님), 응답 시간 뒤에 백분위.
    expect(compactTrigger(rule({ type: 'request', metric: 'latency_p99', threshold: 800, duration: 5 }))).toBe('응답 시간 p99 800\u00a0ms 초과\u00a0·\u00a0최근 5분');
    expect(evaluationSummary(rule({ type: 'request', metric: 'error_rate', duration: 60, cooldown: 90 })))
      .toBe('최근 1시간 구간을 1분마다 평가\u00a0·\u00a090초 쿨다운');
    expect(evaluationSummary(rule({ duration: 5, cooldown: 3600 }))).toBe('5분 동안 지속\u00a0·\u00a01시간 쿨다운');
  });
});

describe('summarize', () => {
  it('has no rate and no bar before stats arrive', () => {
    expect(summarize(null)).toEqual({ totalSent: 0, totalFailed: 0, successRate: null, rateTone: null });
  });

  it('has no rate when nothing was sent, instead of 0%', () => {
    expect(summarize({ totalSent: 0, totalFailed: 0, successRate: 0, byChannel: {}, byAlertType: {} }).successRate).toBeNull();
  });

  it('grades the rounded rate', () => {
    const tone = (successRate: number) => summarize({ totalSent: 1, totalFailed: 0, successRate, byChannel: {}, byAlertType: {} }).rateTone;
    expect(tone(94.5)).toBe('healthy');
    expect(tone(94.4)).toBe('warn');
    expect(tone(80)).toBe('warn');
    expect(tone(79.4)).toBe('error');
    expect(tone(0)).toBe('error');
  });
});

describe('historyStatus', () => {
  it('shows unknown statuses as idle with their raw name', () => {
    expect(historyStatus('failed')).toEqual({ tone: 'error', label: '실패' });
    // 대기는 문제가 아니다: 확인 필요(warn)가 아니라 대기 모양이다.
    expect(historyStatus('pending')).toEqual({ tone: 'idle', label: '대기' });
    expect(historyStatus('throttled')).toEqual({ tone: 'idle', label: 'throttled' });
  });
});

describe('rule order', () => {
  it('puts firing rules first, then the most recently fired, then severity with symptoms before causes', () => {
    const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    const rules = [
      rule({ id: 'infra-crit', name: 'a', severity: 'critical' }),
      rule({ id: 'uptime-crit', name: 'b', severity: 'critical', type: 'service', metric: 'status_change' }),
      rule({ id: 'recent', name: 'c', lastTriggeredAt: ago(5) }),
      rule({ id: 'firing', name: 'd', firingSince: ago(30), lastTriggeredAt: ago(30) }),
      rule({ id: 'older', name: 'e', lastTriggeredAt: ago(60) }),
    ];
    expect(rules.slice().sort(compareRuleStatus).map((r) => r.id)).toEqual(['firing', 'recent', 'older', 'uptime-crit', 'infra-crit']);
  });
});
