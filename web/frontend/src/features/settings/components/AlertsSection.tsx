import { SegmentedControl } from '../../../components/common';
import { SectionCard } from './SectionCard';
import { SettingRow } from './SettingRow';

const OPTIONS = [1, 2, 3, 5];

// 업타임 장애 판정(연속 실패 횟수). 하트비트는 서버가 늘 1회로 본다(checker.FailureThreshold). 백엔드 /settings의 alerts.consecutiveFailures와
// 1:1 — 선택 즉시 저장된다 (별도 저장 버튼 없음).
export function AlertsSection({ value, loading, onChange }: {
  value: number;
  loading: boolean;
  onChange: (n: number) => void;
}) {
  // 표준 옵션 밖의 값(config 직접 수정 등)도 선택지로 노출해 현재값이 숨지 않게 한다.
  const options = OPTIONS.includes(value) ? OPTIONS : [...OPTIONS, value].sort((a, b) => a - b);

  return (
    <SectionCard title="장애 기준">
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
    </SectionCard>
  );
}
