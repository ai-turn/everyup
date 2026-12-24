import type { ReactNode } from 'react';
import { THEMES, type Theme } from '../../../contexts/themes';
import { useTheme } from '../../../contexts/ThemeContext';
import { Check } from 'lucide-react';
import { SELECTED_CELL } from '../../../components/common/selectedCell';

// 견본은 테마의 배경과 강조색 토큰을 그대로 읽는다.
function Swatch({ theme }: { theme: Theme }) {
  return (
    <span data-theme={theme} aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-sm border border-border-strong bg-bg">
      <span className="size-1.5 rounded-full bg-accent" />
    </span>
  );
}

function Choice({ label, checked, onChange, children }: { label: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="cursor-pointer">
      <input type="radio" name="theme" checked={checked} onChange={onChange} className="peer sr-only" />
      <span data-layout-card className={`flex min-h-11 items-center gap-1.5 rounded-control forced-colors:border px-2 sm:min-h-8 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus ${
        checked ? SELECTED_CELL : 'inset-ring inset-ring-border hover:inset-ring-border-strong hover:bg-surface-hover active:bg-surface-active'}`}>
        {children}
        <span className="flex-1 type-label-sm text-text">
          {label}
        </span>
        {checked && <Check size={12} aria-hidden="true" className="shrink-0 text-text" />}
      </span>
    </label>
  );
}

// 라디오 그룹. 첫 선택지 `시스템 설정`은 고른 테마를 지우고 OS의 라이트·다크를 다시 따른다(처음 상태, DESIGN.md §1.1).
export function ThemePicker({ value, onChange }: { value: Theme; onChange: (theme: Theme) => void }) {
  const { followsSystem, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="테마" className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
      <Choice label="시스템 설정" checked={followsSystem} onChange={() => setTheme('system')}>
        {/* OS가 고르는 라이트와 다크 견본을 나란히 보인다. */}
        <span className="flex gap-0.5">
          <Swatch theme="light" />
          <Swatch theme="dark" />
        </span>
      </Choice>
      {THEMES.map((t) => {
        const checked = !followsSystem && value === t.value;
        return (
          <Choice key={t.value} label={t.label} checked={checked} onChange={() => onChange(t.value)}>
            <Swatch theme={t.value} />
          </Choice>
        );
      })}
    </div>
  );
}
