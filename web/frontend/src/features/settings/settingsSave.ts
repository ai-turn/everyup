import type { AppSettings, SettingsPatch } from '../../services/api';
import { intervalLabel, retentionDays, retentionLabel } from './retentionLabel';

/** 환경 설정 홈에서 바로 저장하는 값 하나하나와 그 값이 든 묶음. */
const GROUP = {
  metrics: 'retention',
  logs: 'retention',
  auditDays: 'retention',
  collectInterval: 'system',
  consecutiveFailures: 'alerts',
  ackNotify: 'alerts',
} as const;

export interface SettingValues {
  metrics: string;
  logs: string;
  auditDays: number;
  collectInterval: number;
  consecutiveFailures: number;
  ackNotify: boolean;
}
export type SettingKey = keyof SettingValues;

export function readSetting<K extends SettingKey>(settings: AppSettings, key: K): SettingValues[K] {
  return (settings[GROUP[key]] as Record<string, unknown>)[key] as SettingValues[K];
}

/**
 * 값 하나를 바꿀 때 보낼 패치와 화면에 먼저 그릴 값.
 * 패치에는 바꾼 필드만 든다: 옆 필드를 화면 값으로 함께 보내면, 그 값이 서버와 다를 때(조회 실패 뒤 기본값 등) 실제 설정을 덮어쓴다.
 * 서버 값을 한 번도 받지 못했으면(`base`가 null) 아무것도 저장하지 않는다.
 */
export function planSettingSave<K extends SettingKey>(base: AppSettings | null, key: K, value: SettingValues[K]) {
  if (!base) return null;
  const group = GROUP[key];
  const patch = { [group]: { [key]: value } } as SettingsPatch;
  const next = { ...base, [group]: { ...base[group], [key]: value } } as AppSettings;
  return { patch, next };
}

/** 화면의 라벨과 그 뒤에 붙는 목적격 조사. 저장 토스트·확인 창이 이 이름으로 무엇을 바꿨는지 말한다. */
export const SETTING_LABEL: Record<SettingKey, [label: string, object: string]> = {
  collectInterval: ['수집 주기', '를'],
  metrics: ['메트릭 보존 기간', '을'],
  logs: ['로그 보존 기간', '을'],
  auditDays: ['감사 로그 보존 기간', '을'],
  consecutiveFailures: ['연속 실패 횟수', '를'],
  ackNotify: ['확인 알림', '을'],
};

/** 값의 화면 표기(`90일`, `1년`, `30초`, `3회`, `켜짐`). */
export function settingValueLabel<K extends SettingKey>(key: K, value: SettingValues[K]): string {
  switch (key) {
    case 'metrics': case 'logs': case 'auditDays': return retentionLabel(value as string | number);
    case 'collectInterval': return intervalLabel(value as number);
    case 'consecutiveFailures': return `${value as number}회`;
    default: return value ? '켜짐' : '꺼짐';
  }
}

/** 보존 기간을 줄이는가. 줄이면 그보다 오래된 데이터가 자정 정리에서 지워져 되돌릴 수 없으므로 저장 전에 묻는다(DESIGN.md §6). */
export function shortensRetention<K extends SettingKey>(key: K, from: SettingValues[K], to: SettingValues[K]): boolean {
  if (key !== 'metrics' && key !== 'logs' && key !== 'auditDays') return false;
  return retentionDays(to as string | number) < retentionDays(from as string | number);
}
