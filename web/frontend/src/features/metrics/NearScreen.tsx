import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CHART_HEIGHT } from '../../components/charts';

/**
 * 화면에 가까워지면 그리고, 한 번 그린 뒤에는 그대로 둔다. 서버의 메트릭 탭은 차트가 수십 개라 한꺼번에 그리면
 * 보이는 차트까지 몇 초씩 늦게 바뀐다. 그 전에는 차트와 같은 높이의 빈자리라 스크롤이 밀리지 않는다.
 */
export function NearScreen({ always = false, height = CHART_HEIGHT, children }: { always?: boolean; height?: number; children: ReactNode }) {
  const [near, setNear] = useState(always);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (near || !ref.current) return;
    // 화면 하나만큼 앞에서 그린다. 본문이 스크롤러라 여백이 먹도록 그 스크롤러를 기준으로 삼는다.
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setNear(true); },
      { root: ref.current.closest('[data-scroll-y]'), rootMargin: '100% 0px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near]);
  return near ? children : <div ref={ref} style={{ height }} />;
}
