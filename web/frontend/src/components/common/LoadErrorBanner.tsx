import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button } from './Button';
import { RefreshCwOff } from 'lucide-react';

/**
 * 화면 일부의 조회 실패 — 경고 아이콘 + 중립 글자 + `다시 시도`(DESIGN §4.1).
 * 문장을 경고색으로 칠하지 않는다: 색은 아이콘 하나에만 싣는다(§5.3).
 *
 * `inline`: 표 칸·카드·차트 카드 안처럼 상자를 하나 더 두면 카드 속 카드가 되는 자리.
 * `children`: `다시 시도` 대신 놓을 조작(기간 선택 등).
 *
 * 다시 시도에 성공하면 배너가 사라지며 누른 버튼도 함께 없어져 포커스가 문서 맨 앞으로 떨어졌다. 그래서 배너 안에 포커스가
 * 있던 채로 사라지면, 배너를 품은 영역(탭 패널·섹션·대화 상자)의 제목으로 옮긴다. 키보드 사용자는 결과를 그 자리에서 읽는다.
 */
function useFocusRegionOnRemoval() {
  const ref = useRef<HTMLDivElement>(null);
  // layout 정리는 DOM에서 떼기 전에 돈다: 그때 포커스가 안에 있었는지 본다.
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      const region = element.parentElement?.closest<HTMLElement>('[role="tabpanel"], section, [role="region"], dialog, [role="dialog"], main');
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const target = region?.querySelector<HTMLElement>('h1, h2, h3') ?? region ?? document.getElementById('main-content');
        if (!target) return;
        if (!target.hasAttribute('tabindex') && target.tabIndex < 0) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      });
    };
  }, []);
  return ref;
}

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

/**
 * 목록(`List`) 안 한 줄(`ListRow`)의 불러오기 실패. 환경 설정 홈의 관리 줄(사용자·API 토큰·감사 로그·점검 시간)이 같은 줄을
 * 넷이 따로 복사하고 있었다. 경고 아이콘은 다른 줄의 표지 열(20px)에, 제목과 다시 시도는 제목 열에 서서 줄들의 정렬선이 그대로다.
 * 같은 목록에 다시 시도가 여럿 생길 수 있으니 `retryLabel`로 무엇을 다시 하는지 밝힌다. 다시 시도 중에도 줄을 남기려면 `retrying`.
 */
export function ListRowError({ title, onRetry, retryLabel = '다시 시도', retrying = false }: {
  title: string;
  onRetry: () => void;
  retryLabel?: string;
  retrying?: boolean;
}) {
  const ref = useFocusRegionOnRemoval();
  return (
    // 줄 사이 선은 ListRow와 같다.
    <li className="relative [&+&]:before:absolute [&+&]:before:inset-x-0 [&+&]:before:top-0 [&+&]:before:border-t [&+&]:before:border-border">
      <div ref={ref} role="status" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-label px-4 py-2.5">
        <span className="flex h-5 min-w-5 items-center justify-center"><RefreshCwOff className="text-attn-text" /></span>
        <p className="type-label text-text">{title}</p>
        <Button size="sm" variant="secondary" className="col-start-2 min-w-28 justify-self-start" loading={retrying} onClick={onRetry}>{retryLabel}</Button>
      </div>
    </li>
  );
}
