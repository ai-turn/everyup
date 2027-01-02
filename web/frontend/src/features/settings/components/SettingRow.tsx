import type { ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button, LoadErrorBanner, SegmentedControl, Toggle } from '../../../components/common';
import { ROW_HOVER } from '../../../components/common/cardLink';
import { Skeleton } from '../../../components/skeleton/SkeletonBase';
import type { AppSettings } from '../../../services/api';
import {
  readSetting, settingName, settingOptions, settingValueLabel, shortenWarning, type ChoiceKey, type ChoiceValue,
} from '../settingsSave';

const LINE = 'flex min-h-13 w-full items-center gap-heading py-2 text-start';

const CHEVRON_SPACE = <span aria-hidden="true" className="w-4 shrink-0" />;

/** 저장한 줄에 남는 표시. 낭독은 화면의 role=status 하나가 맡아(SettingsView) 여기서는 숨긴다: 줄 버튼의 이름에 섞이지 않는다. */
const Saved = () => <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-1 type-caption text-text-muted"><Check size={14} />저장됨</span>;

/**
 * 값 한 줄: 이름과 지금 값. `onToggle`이 있으면 줄 전체가 펼침 버튼이고, 없으면(읽기 전용, 환경변수가 정한 값, 불러오는 중) 값만 보인다.
 * 환경 설정 첫 화면의 모든 값이 이 모양이다(DESIGN.md §3.12). 펼친 조작은 `children`으로 줄 바로 아래에 둔다.
 */
export function ValueRow({ id, label, scope, note, value, saved = false, open = false, chevronSpace = false, onToggle, inset = 'px-4', children }: {
  id?: string;
  label: string;
  /** 이름 옆의 흐린 글자: 값이 적용되는 범위(`이 브라우저`)나 값을 정한 곳(`환경변수로 정함`). */
  scope?: string;
  /** 이름 아래 한 줄: 저장했지만 아직 적용되지 않은 값처럼 지금 값만으로는 알 수 없는 사실. */
  note?: string;
  /** undefined = 불러오는 중. */
  value?: string;
  saved?: boolean;
  open?: boolean;
  /** 꺾쇠 없는 줄에도 그 자리를 비워 둔다. 값의 오른쪽 끝이 다른 줄과 맞고, 불러온 값이 옆으로 밀리지 않는다. */
  chevronSpace?: boolean;
  onToggle?: () => void;
  inset?: 'px-4' | 'px-5';
  children?: ReactNode;
}) {
  const body = <>
    <span className="min-w-0 flex-1">
      <span className="block type-label text-text">{label}{scope && <span className="ms-2 type-caption text-text-faint">{scope}</span>}</span>
      {note && <span className="mt-intra block type-caption-stack text-text-muted">{note}</span>}
    </span>
    {saved && <Saved />}
    {value === undefined ? <Skeleton className="h-4 w-10" /> : <span className="shrink-0 type-body tabular-nums text-text-muted">{value}</span>}
  </>;
  if (!onToggle) return <div className={`${LINE} ${inset}`}>{body}{chevronSpace && CHEVRON_SPACE}</div>;
  return <>
    <button type="button" id={id} aria-expanded={open} aria-controls={`${id}-edit`} onClick={onToggle}
      className={`${LINE} ${inset} row-inset cursor-pointer ${ROW_HOVER} focus-visible:relative`}>
      {body}
      <ChevronDown className={`shrink-0 text-text-faint transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && <div id={`${id}-edit`} className={`${inset} pt-lead pb-4`}>{children}</div>}
  </>;
}

export interface Draft { value: ChoiceValue; saving: boolean; error?: string }

/** 펼친 줄의 조작: 고르고, 저장하거나 취소한다. 줄이는 저장은 무엇이 지워지는지 말하고 버튼 이름이 결과를 말한다. */
export function ChoiceEditor({ id, setting, settings, draft, onChange, onSave, onCancel }: {
  id: string; setting: ChoiceKey; settings: AppSettings; draft: Draft; onChange: (value: ChoiceValue) => void; onSave: () => void; onCancel: () => void;
}) {
  const value = readSetting(settings, setting);
  const options = settingOptions(setting, value);
  const warning = shortenWarning(settings, setting, draft.value);
  const following = settings.alerts.followingRules;
  const to = settingValueLabel(setting, draft.value);
  return (
    <div className="space-y-heading">
      <SegmentedControl ariaLabel={settingName(setting)} value={String(draft.value)}
        options={options.map((v) => ({ value: String(v), label: settingValueLabel(setting, v) }))}
        onChange={(picked) => { const next = options.find((v) => String(v) === picked); if (next !== undefined && !draft.saving) onChange(next); }} />
      {warning && <p id={`${id}-warning`} className="type-body text-pretty text-text">{warning}</p>}
      {setting === 'consecutiveFailures' && following > 0 && <p className="type-body text-text-muted">같은 횟수를 쓰는 알림 규칙 {following}개도 함께 바뀝니다.</p>}
      {setting === 'systemMetrics' && <p className="type-body text-pretty text-text-muted">1시간마다 계산한 평균과 최댓값은 이 기간과 관계없이 13개월 동안 남습니다.</p>}
      {setting === 'collectInterval' && draft.value !== settings.system.runningCollectInterval && <p className="type-body text-text-muted">EveryUp을 다시 시작하면 적용됩니다.</p>}
      {draft.error && <LoadErrorBanner inline title="저장하지 못했습니다" message={draft.error} />}
      <div className="flex gap-2">
        <Button size="sm" variant={warning ? 'danger' : 'primary'} disabled={draft.value === value} loading={draft.saving}
          aria-describedby={warning ? `${id}-warning` : undefined} onClick={onSave}>
          {warning ? `${to}${to.endsWith('일') ? '로' : '으로'} 줄이기` : draft.error ? '다시 시도' : '저장'}
        </Button>
        <Button size="sm" variant="ghost" disabled={draft.saving} onClick={onCancel}>취소</Button>
      </div>
    </div>
  );
}

/** 켜고 끄는 값은 펼치지 않고 줄의 스위치로 바꾼다. 스위치의 오른쪽 끝은 다른 줄의 값과 같은 자리다(꺾쇠 폭 16px + 간격만큼 안쪽). */
export function SwitchRow({ label, checked, saving, saved, error, onChange, onRetry }: {
  label: string; checked: boolean; saving: boolean; saved: boolean; error?: string; onChange: (on: boolean) => void; onRetry: () => void;
}) {
  return <>
    <div className={`${LINE} px-4`}>
      <span className="min-w-0 flex-1 type-label text-text">{label}</span>
      {saved && <Saved />}
      <Toggle checked={checked} busy={saving} onChange={onChange} ariaLabel={label} />
      {CHEVRON_SPACE}
    </div>
    {error && <div className="px-4 pt-2 pb-4"><LoadErrorBanner inline title="저장하지 못했습니다" message={error} onRetry={onRetry} retrying={saving} /></div>}
  </>;
}
