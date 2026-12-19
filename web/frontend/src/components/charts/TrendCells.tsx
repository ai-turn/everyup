import { LevelBlock } from './LevelBlock';
import type { LevelMark } from './levelMarks';

/**
 * 표 칸의 작은 막대 추이(오류 묶음·Endpoint 표의 구간별 건수). 값만 받고 시각은 없다(`Sparkline`과 같은 자리).
 * 막대는 레벨 표지(`mark`)로 그린다 — 5xx는 채움, 4xx는 테두리라 색 없이도 갈린다(DESIGN.md §1.5).
 * 장식이라 aria-hidden이다: 건수·처음·마지막 칸이 이미 말한다. 척도는 행마다지만 바닥이 `minScale`이라 1건이 꽉 찬 막대가 되지 않는다.
 * 바닥선을 깐다: 막대가 하나뿐이면 3px 조각만 떠 있어 무엇인지, 기간의 어디쯤인지 읽히지 않았다.
 */
export function TrendCells({ values, mark, minScale = 4, className = '' }: { values: number[]; mark: LevelMark; minScale?: number; className?: string }) {
  const scale = Math.max(minScale, ...values);
  return (
    <div aria-hidden="true" className={`flex h-5 w-full items-end gap-px border-b border-border ${className}`}>
      {values.map((value, index) => (
        <div key={index} className="flex h-full flex-1 flex-col justify-end">
          {value > 0 && <LevelBlock mark={mark} className="w-full" style={{ height: `${(value / scale) * 100}%`, minHeight: 2 }} />}
        </div>
      ))}
    </div>
  );
}
