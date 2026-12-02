import { SegmentedControl, Toggle } from '../../../components/common';
import { SectionCard } from './SectionCard';
import { SettingRow } from './SettingRow';

const OPTIONS = [1, 2, 3, 5];

// 업타임 장애 판정(연속 실패 횟수). 하트비트는 서버가 늘 1회로 본다(checker.FailureThreshold). 백엔드 /settings의 alerts.consecutiveFailures와
// 1:1 — 선택 즉시 저장된다 (별도 저장 버튼 없음).
export function AlertsSection({ value, loading, onChange, ackNotify, onAckNotifyChange }: {
  value: number;
  loading: boolean;
  onChange: (n: number) => void;
  /** 장애를 확인하면 같은 채널에 "<이름>이 확인했습니다"를 한 번 보낸다(전역, 기본 켬). 규칙마다 두지 않는다. */
  ackNotify: boolean;
  onAckNotifyChange: (on: boolean) => void;
}) {
  // 표준 옵션 밖의 값(config 직접 수정 등)도 선택지로 노출해 현재값이 숨지 않게 한다.
  const options = OPTIONS.includes(value) ? OPTIONS : [...OPTIONS, value].sort((a, b) => a - b);

  return (
    <SectionCard title="장애 판정과 확인">
      {loading ? (
        <div className="h-10 bg-surface-hover rounded-lg animate-pulse" />
      ) : (
        <SettingRow
          label="연속 실패 횟수"
          description={`업타임 체크가 ${value}회 연속 실패하면 장애로 기록합니다`}
        >
          <SegmentedControl
            size="md"
            ariaLabel="연속 실패 횟수"
            options={options.map((n) => ({ value: String(n), label: `${n}회` }))}
            value={String(value)}
            onChange={(v) => onChange(Number(v))}
          />
        </SettingRow>
      )}
      {!loading && (
        <SettingRow label="확인 알림" description="장애를 확인하면 알림을 받은 채널에 누가 확인했는지 한 번 보냅니다">
          <Toggle checked={ackNotify} onChange={onAckNotifyChange} ariaLabel="확인 알림" />
        </SettingRow>
      )}
    </SectionCard>
  );
}
