import { THEMES, type Theme } from '../../../contexts/themes';

// 라디오 그룹. 견본은 data-theme를 단 요소 안에서 그 테마의 토큰을 그대로 읽는다(색 값을 따로 두지 않는다).
export function ThemePicker({ value, onChange }: { value: Theme; onChange: (theme: Theme) => void }) {
  return (
    <div role="radiogroup" aria-label="테마" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {THEMES.map((t) => (
        <label key={t.value} className="cursor-pointer">
          <input
            type="radio"
            name="theme"
            value={t.value}
            checked={value === t.value}
            onChange={() => onChange(t.value)}
            className="peer sr-only"
          />
          <span
            className="flex flex-col gap-label rounded-lg border border-border p-2 transition-colors hover:border-border-strong peer-checked:border-accent peer-checked:bg-surface-hover peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
          >
            <span
              data-theme={t.value}
              aria-hidden="true"
              className="flex h-12 items-end gap-1.5 rounded-md border border-border bg-bg p-1.5"
            >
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
            <span className="type-label-sm text-text">{t.label}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
