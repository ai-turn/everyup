import type { AppSettings, SettingsPatch } from '../../services/api';
import { AUDIT_RETENTION_DAYS } from '../audit/auditDisplay';
import { formatDuration } from '../../utils/incidentFormat';
import { retentionDays, retentionLabel } from './retentionLabel';

/** 환경 설정 첫 화면에서 저장하는 값 하나하나와 그 값이 든 묶음. */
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
/** 펼쳐서 고르는 값. 켜고 끄는 `ackNotify`는 줄의 스위치가 바로 바꾼다. */
export type ChoiceKey = Exclude<SettingKey, 'ackNotify'>;
export type ChoiceValue = SettingValues[ChoiceKey];

export function readSetting<K extends SettingKey>(settings: AppSettings, key: K): SettingValues[K] {
  return (settings[GROUP[key]] as unknown as Record<string, unknown>)[key] as SettingValues[K];
}

/** 환경변수가 정한 값인지. 화면에서 바꿔도 다시 시작하면 되돌아가므로 값만 보인다. */
export const isFromEnv = (settings: AppSettings, key: SettingKey) => settings.fromEnv?.includes(`${GROUP[key]}.${key}`) ?? false;

/**
 * 값 하나를 바꿀 때 보낼 패치와, 저장된 뒤 화면에 그릴 값.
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

/**
 * 줄의 이름. 보존 기간의 이름은 실제로 지우는 대상이다: 저장 키 `metrics`는 서버 메트릭이 아니라 업타임 체크 기록을 지운다
 * (checker/recorder.go cleanup). 키는 호환을 위해 그대로 둔다.
 */
export const SETTING_LABEL: Record<SettingKey, string> = {
  collectInterval: 'EveryUp 서버 수집 주기',
  consecutiveFailures: '장애로 기록할 연속 실패',
  ackNotify: '장애를 확인하면 채널에 알리기',
  metrics: '업타임 체크 기록',
  logs: '로그',
  auditDays: '감사 로그',
};

const RETENTION_KEYS: readonly SettingKey[] = ['metrics', 'logs', 'auditDays'];
const isRetention = (key: SettingKey) => RETENTION_KEYS.includes(key);

/** 섹션 제목 없이 읽히는 자리의 이름. `로그`만으로는 무엇을 고르는지 알 수 없어 `로그 보존 기간`이다. */
export const settingName = (key: SettingKey) => (isRetention(key) ? `${SETTING_LABEL[key]} 보존 기간` : SETTING_LABEL[key]);

/** 값의 화면 표기(`90일`, `1년`, `30초`, `3회`, `켜짐`). */
export function settingValueLabel(key: SettingKey, value: SettingValues[SettingKey]): string {
  if (isRetention(key)) return retentionLabel(value as string | number);
  switch (key) {
    case 'collectInterval': return formatDuration(value as number, { exact: true });
    case 'consecutiveFailures': return `${value as number}회`;
    default: return value ? '켜짐' : '꺼짐';
  }
}

const OPTIONS: { [K in ChoiceKey]: readonly SettingValues[K][] } = {
  collectInterval: [5, 15, 30, 60, 300],
  consecutiveFailures: [1, 2, 3, 5],
  metrics: ['7d', '30d', '90d', '1y'],
  logs: ['1d', '3d', '7d', '30d'],
  auditDays: AUDIT_RETENTION_DAYS,
};

/**
 * 고를 수 있는 값. config.json이나 환경변수로 넣은 목록 밖의 값(`45초`, `14일`)도 크기 순서에 끼워 지금 값이 늘 보인다.
 * 표기만 다른 같은 기간(`365d`와 `1y`)은 지금 값 하나로 합친다: `1년`이 두 칸이 되지 않는다.
 */
export function settingOptions(key: ChoiceKey, current: ChoiceValue): ChoiceValue[] {
  const size = (v: ChoiceValue) => (isRetention(key) ? retentionDays(v) : Number(v));
  return [...OPTIONS[key].filter((v) => size(v) !== size(current)), current].sort((a, b) => size(a) - size(b));
}

/**
 * 보존 기간을 줄이는 저장이면 무엇이 언제 지워지는지 말하는 문장. 되돌릴 수 없으므로 저장 전에 보인다(DESIGN.md §6).
 * 정리는 매일 자정에 서버의 시간대로 돈다(checker/scheduler.go). 보는 사람의 `오늘 자정`과 다를 수 있다.
 */
export function shortenWarning(key: SettingKey, from: SettingValues[SettingKey], to: SettingValues[SettingKey]): string | undefined {
  if (!isRetention(key) || retentionDays(to as string | number) >= retentionDays(from as string | number)) return undefined;
  return `${settingValueLabel(key, to)}보다 오래된 ${SETTING_LABEL[key]}${key === 'metrics' ? '은' : '는'} 서버 시간으로 다음 자정에 삭제되고 되돌릴 수 없습니다.`;
}
