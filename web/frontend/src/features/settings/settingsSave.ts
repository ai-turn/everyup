import type { AppSettings, SettingsPatch } from '../../services/api';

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
