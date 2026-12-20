import type { ReactNode } from 'react';
import { THEMES, type Theme } from '../../../contexts/themes';
import { useTheme } from '../../../contexts/ThemeContext';
import { Check } from 'lucide-react';

// 견본 한 칸. data-theme를 단 요소 안에서 그 테마의 토큰을 그대로 읽는다(색 값을 따로 두지 않는다).
// 고른 카드(surface-hover) 위에서는 어두운 테마 넷의 border가 바탕과 같아 견본 가장자리가 사라진다. 그때만 border-strong이다.
function Swatch({ theme, current = false }: { theme: Theme; current?: boolean }) {
  return (
    <span data-theme={theme} aria-hidden="true" className={`flex h-12 items-end gap-1.5 rounded-md border bg-bg p-1.5 ${current ? 'border-border-strong' : 'border-border'}`}>
      <span className="h-full flex-1 rounded-sm bg-surface-hover" />
      {/* 어두운 테마끼리는 바탕만으로 구분이 어려워 상태색 셋을 함께 보인다. */}
      <span className="flex h-full flex-col items-end justify-between">
        <span className="flex gap-1">
          <span className="size-1.5 rounded-full bg-crit" />
          <span className="size-1.5 rounded-full bg-attn" />
          <span className="size-1.5 rounded-full bg-ok" />
        </span>
        <span className="h-2.5 w-5 rounded-sm bg-accent" />
      </span>
    </span>
  );
}

// 고른 카드는 색만으로 말하지 않는다: 2px 강조 선(테두리 + 안쪽 1px)과 라벨 옆 체크. 강제 색상에서는 테두리와 체크를 Highlight로 그린다(테두리가 모두 같은 색이 되어 선택이 사라졌다).
function Choice({ label, checked, onChange, children }: { label: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="cursor-pointer">
      <input type="radio" name="theme" checked={checked} onChange={onChange} className="peer sr-only" />
      <span data-layout-card className="flex flex-col gap-label rounded-lg border border-border p-2 transition-colors hover:border-border-strong peer-checked:border-accent peer-checked:bg-surface-hover peer-checked:shadow-[inset_0_0_0_1px_var(--accent)] forced-colors:peer-checked:border-[Highlight] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
        {children}
        <span className="flex items-center justify-between gap-2 type-label-sm text-text">
          {label}
          {checked && <Check aria-hidden="true" className="shrink-0 text-accent forced-colors:text-[Highlight]" />}
        </span>
      </span>
    </label>
  );
}

// 라디오 그룹. 첫 선택지 `시스템 설정`은 고른 테마를 지우고 OS의 라이트·다크를 다시 따른다(처음 상태, DESIGN.md §1.1).
export function ThemePicker({ value, onChange }: { value: Theme; onChange: (theme: Theme) => void }) {
  const { followsSystem, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="테마" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Choice label="시스템 설정" checked={followsSystem} onChange={() => setTheme('system')}>
        {/* OS가 고르는 라이트와 다크 견본을 나란히 보인다. */}
        <span className="grid grid-cols-2 gap-1">
          <Swatch theme="light" current={followsSystem} />
          <Swatch theme="dark" current={followsSystem} />
        </span>
      </Choice>
      {THEMES.map((t) => {
        const checked = !followsSystem && value === t.value;
        return (
          <Choice key={t.value} label={t.label} checked={checked} onChange={() => onChange(t.value)}>
            <Swatch theme={t.value} current={checked} />
          </Choice>
        );
      })}
    </div>
  );
}
