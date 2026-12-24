import type { ReactNode } from 'react';
import { useFocusRegionOnRemoval } from '../../hooks/useFocusRegionOnRemoval';
import { Button } from './Button';
import { RefreshCwOff } from 'lucide-react';

/**
 * 화면 일부의 조회 실패 — 경고 아이콘 + 중립 글자 + `다시 시도`(DESIGN §4.1).
 * 문장을 경고색으로 칠하지 않는다: 색은 아이콘 하나에만 싣는다(§5.3).
 *
 * `inline`: 표 칸·카드·차트 카드 안처럼 상자를 하나 더 두면 카드 속 카드가 되는 자리.
 * `children`: `다시 시도` 대신 놓을 조작(기간 선택 등).
 */
export function LoadErrorBanner({ title, message, onRetry, retryLabel = '다시 시도', retrying = false, inline = false, role = 'alert', children }: {
  title: string;
  message?: ReactNode;
  onRetry?: () => void;
  /** 같은 화면에 다시 시도가 여럿이면 무엇을 다시 하는지 밝힌다(`목록 다시 시도`). */
  retryLabel?: string;
  retrying?: boolean;
  inline?: boolean;
  role?: 'alert' | 'status';
  children?: ReactNode;
}) {
  const ref = useFocusRegionOnRemoval();
  // min-w-28: 진행 중 스피너가 붙어도 버튼 폭이 그대로다(같은 화면의 다시 시도들이 함께 잠길 때 줄이 흔들리지 않게).
  const retry = onRetry && <Button size="sm" variant="secondary" className="min-w-28" loading={retrying} onClick={onRetry}>{retryLabel}</Button>;
  if (inline) {
    return (
      <div ref={ref} role={role} className="space-y-label">
        <p className="flex items-start gap-1.5 type-label text-text">
          <RefreshCwOff className="icon-lead text-attn-text" />{title}
        </p>
        {message && <p className="break-words type-body text-text-muted">{message}</p>}
        {retry}{children}
      </div>
    );
  }
  return (
    // 좁으면(글자 칸이 12rem 아래로 줄면) 다시 시도가 다음 줄 오른쪽으로 내려간다. 390px에서 제목이 두세 글자씩 꺾였다.
    <div ref={ref} role={role} className="surface-card flex flex-wrap items-start gap-x-3 gap-y-2 p-4 not-has-[p+*]:items-center">
      <RefreshCwOff className="icon-lead text-attn-text" />
      <div className="min-w-0 flex-1 basis-48">
        <p className="type-label text-text">{title}</p>
        {message && <p className="mt-intra break-words type-body text-text-muted">{message}</p>}
        {children}
      </div>
      {retry && <div className="ml-auto">{retry}</div>}
    </div>
  );
}
