import type { AppSettings, SettingsPatch } from '../../services/api';
import { AUDIT_RETENTION_DAYS } from '../audit/auditDisplay';
import { topicParticle } from '../incidents/ackText';
import { formatClock, formatDuration } from '../../utils/incidentFormat';
import { retentionDays, retentionLabel } from './retentionLabel';

/** 환경 설정 첫 화면에서 저장하는 값 하나하나와 그 값이 든 묶음. */
const GROUP = {
  metrics: 'retention',
  logs: 'retention',
  apiRequestsDays: 'retention',
  spansDays: 'retention',
  otelMetricsDays: 'retention',
  systemMetrics: 'retention',
  auditDays: 'retention',
  collectInterval: 'system',
  consecutiveFailures: 'alerts',
  ackNotify: 'alerts',
} as const;

export interface SettingValues {
  metrics: string;
  logs: string;
  apiRequestsDays: number;
  spansDays: number;
  otelMetricsDays: number;
  systemMetrics: string;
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
 * 값 하나를 바꿀 때 보낼 패치.
 * 바꾼 필드만 든다: 옆 필드를 화면 값으로 함께 보내면, 그 값이 서버와 다를 때(조회 실패 뒤 기본값 등) 실제 설정을 덮어쓴다.
 * 서버 값을 한 번도 받지 못했으면(`base`가 null) 아무것도 저장하지 않는다.
 */
export function settingPatch<K extends SettingKey>(base: AppSettings | null, key: K, value: SettingValues[K]): SettingsPatch | null {
  return base && { [GROUP[key]]: { [key]: value } };
}

/**
 * 줄의 이름. 보존 기간의 이름은 실제로 지우는 대상이다: 저장 키 `metrics`는 서버 메트릭이 아니라 업타임 체크 기록을 지운다
 * (checker/recorder.go cleanup). 키는 호환을 위해 그대로 둔다.
 */
export const SETTING_LABEL: Record<SettingKey, string> = {
  consecutiveFailures: '업타임 장애로 기록할 연속 실패',
  ackNotify: '누가 장애를 확인했는지 채널에 알리기',
  collectInterval: 'EveryUp이 설치된 서버의 CPU·메모리 수집 주기',
  metrics: '업타임 체크 기록',
  apiRequestsDays: 'API 요청',
  spansDays: '트레이스',
  logs: '로그',
  otelMetricsDays: '메트릭',
  systemMetrics: '인프라 기록',
  auditDays: '감사 로그',
};

/** `데이터 보존`의 줄. 데이터의 순서(DESIGN.md §3.11 규칙 2) 뒤에 감사 로그가 온다. */
export const RETENTION_KEYS: readonly SettingKey[] = ['metrics', 'apiRequestsDays', 'spansDays', 'logs', 'otelMetricsDays', 'systemMetrics', 'auditDays'];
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
  // 화면은 최근 24시간까지만 보여 준다. 기본값보다 긴 기간은 볼 곳이 없어 두지 않는다.
  apiRequestsDays: [1, 3, 7, 14],
  spansDays: [1, 3, 7],
  otelMetricsDays: [1, 3, 7],
  systemMetrics: ['1d', '3d', '7d'],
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
 * 다음 정리 시각을 보는 사람의 시간대로 읽는다(`내일 09:00`). 정리는 하루에 한 번이라, 화면을 오래 열어 받은 시각이 지났으면
 * 하루씩 더한다.
 */
export function cleanupTime(nextCleanupAt: string, now = new Date()): string {
  const at = new Date(nextCleanupAt);
  while (at <= now) at.setDate(at.getDate() + 1);
  const day = at.toDateString() === now.toDateString() ? '오늘' : '내일';
  return `${day} ${formatClock(at)}`;
}

/** 보존 기간을 줄이는 저장이면 무엇이 언제 지워지는지 말하는 문장. 되돌릴 수 없으므로 저장 전에 보인다(DESIGN.md §6). */
export function shortenWarning(settings: AppSettings, key: SettingKey, to: SettingValues[SettingKey], now?: Date): string | undefined {
  if (!isRetention(key) || retentionDays(to as string | number) >= retentionDays(readSetting(settings, key) as string | number)) return undefined;
  const label = SETTING_LABEL[key];
  return [
    `${settingValueLabel(key, to)}보다 오래된 ${label}${topicParticle(label)} ${cleanupTime(settings.retention.nextCleanupAt, now)}에 삭제되고 되돌릴 수 없습니다.`,
    // 90일 업타임은 시간별 집계로 센다(metric_hours). 체크 기록을 지워도 줄지 않는다.
    key === 'metrics' && '90일 업타임은 그대로 남습니다.',
    '디스크 사용량은 바로 줄지 않습니다.',
  ].filter(Boolean).join(' ');
}
