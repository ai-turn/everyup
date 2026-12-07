import { LoaderCircle } from 'lucide-react';

/**
 * 알림 화면의 불러오는 중 표시 하나. 규칙 탭·발송 이력·채널 목록·규칙 수정 패널·채널 페이지가 같이 쓴다.
 * 예전에는 회전 아이콘 + `로딩 중…`, 뼈대, CSS 고리 세 가지였고 화면 낭독기에는 아무것도 알리지 않았다(alerts#35).
 * 빨리 끝나면 번쩍이지 않도록 400ms 뒤에 나타난다(appear-delayed).
 */
export function LoadingState({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="appear-delayed flex items-center justify-center gap-2 px-4 py-12 type-body text-text-muted">
      <LoaderCircle className="animate-spin" aria-hidden="true" />
      {label} 불러오는 중…
    </div>
  );
}
