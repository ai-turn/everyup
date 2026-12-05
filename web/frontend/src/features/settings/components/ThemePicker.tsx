import type { ReactNode } from 'react';
import { THEMES, type Theme } from '../../../contexts/themes';
import { useTheme } from '../../../contexts/ThemeContext';

// 견본 한 칸. data-theme를 단 요소 안에서 그 테마의 토큰을 그대로 읽는다(색 값을 따로 두지 않는다).
function Swatch({ theme }: { theme: Theme }) {
  return (
    <span data-theme={theme} aria-hidden="true" className="flex h-12 items-end gap-1.5 rounded-md border border-border bg-bg p-1.5">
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

function Choice({ label, checked, onChange, children }: { label: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="cursor-pointer">
      <input type="radio" name="theme" checked={checked} onChange={onChange} className="peer sr-only" />
      <span className="flex flex-col gap-label rounded-lg border border-border p-2 transition-colors hover:border-border-strong peer-checked:border-accent peer-checked:bg-surface-hover peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
        {children}
        <span className="type-label-sm text-text">{label}</span>
      </span>
    </label>
  );
}

// 라디오 그룹. 첫 선택지 `시스템`은 고른 테마를 지우고 OS의 라이트·다크를 다시 따른다(처음 상태, DESIGN.md §1.1).
export function ThemePicker({ value, onChange }: { value: Theme; onChange: (theme: Theme) => void }) {
  const { followsSystem, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="테마" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Choice label="시스템" checked={followsSystem} onChange={() => setTheme('system')}>
        {/* OS가 고르는 라이트와 다크 견본을 나란히 보인다. */}
        <span className="grid grid-cols-2 gap-1">
          <Swatch theme="light" />
          <Swatch theme="dark" />
        </span>
      </Choice>
      {THEMES.map((t) => (
        <Choice key={t.value} label={t.label} checked={!followsSystem && value === t.value} onChange={() => onChange(t.value)}>
          <Swatch theme={t.value} />
        </Choice>
      ))}
    </div>
  );
}
