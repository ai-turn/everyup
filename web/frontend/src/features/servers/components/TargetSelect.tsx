import { Select } from '../../../components/common';
import { TARGET_NOUN } from '../../metrics/metricPresentation';
import type { ServerTarget } from '../serverTargets';

/** 서버의 로그·메트릭 탭에서 대상을 고른다. 고르지 않으면 전체다(null). 고른 대상은 주소의 `?app=` 또는 `?container=`에 남는다. */
export function TargetSelect({ label, targets, value, onChange }: { label: string; targets: ServerTarget[]; value?: string; onChange: (id: string | null) => void }) {
  return (
    <Select aria-label={label} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)} wrapperClassName="min-w-0 w-full sm:w-64">
      <option value="">전체</option>
      {targets.map((target) => <option key={target.id} value={target.id} data-container={target.kind === 'container' ? target.name : undefined}>{target.name} · {TARGET_NOUN[target.kind]}</option>)}
    </Select>
  );
}
