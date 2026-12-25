import type { ReactNode } from 'react';
import { goToInfraTrend } from '../usage';

/** 상태 줄의 원인 글자(`메모리 72.8%(기준 70%)`)에서 그 차트로 옮겨 가는 링크. 직접 연결과 Docker 호스트의 인프라 탭이 함께 쓴다(DESIGN.md §4.7).
 * 차트가 두 열인 `lg`부터는 바로 아래 카드가 같은 값을 말하므로 좁은 폭에만 보인다. */
export function InfraCauseLink({ chart, children }: { chart: string; children: ReactNode }) {
  return (
    <button type="button" onClick={() => goToInfraTrend(chart)}
      className="relative cursor-pointer text-text link-underline before:absolute before:inset-x-0 before:-inset-y-3.5 before:content-[''] sm:before:-inset-y-1 lg:hidden">
      {children}
    </button>
  );
}
