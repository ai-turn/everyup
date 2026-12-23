import type { ComponentProps, ReactNode } from 'react';
import { Stat, StatCard } from './Stat';

export type MetricCell = Pick<ComponentProps<typeof Stat>, 'label' | 'status' | 'value' | 'unit' | 'detail'> & { key: string };

/**
 * 수치 카드 줄: 칸마다 수치 카드(`StatCard`)이고 사이는 16px이다(DESIGN.md §3.1·§4.7, 2026-12-22. 그전에는 테두리 하나를 세로선으로 나눈 띠였다).
 * 서버 개요의 주요 지표(업타임 · API 오류율 · CPU · 메모리 · 디스크)와 API 요청 탭의 최근 10분(요청 · 오류율 · p95)이 같이 쓴다.
 * 상태는 라벨 옆 모양과 낱말(`Stat status`)이 말하고, 확인 필요(warn)는 값도 `attn-text`다(색만으로 말하지 않는다). 장애 표시는 값을
 * 칠하지 않는다: 업타임 칸의 90일 값은 장애 중에도 나쁜 값이 아니다. 보조 글은 값 아래에서 칸 너비에 맞춰 줄을 바꾼다.
 * 한 줄로 펼칠지는 화면 폭이 아니라 줄이 놓인 자리의 폭으로 정한다(@container): 좁으면 두 칸씩 놓고, 홀수 개면 마지막 칸이 한 줄을 다 쓴다.
 * 숫자와 단위는 줄을 바꾸지 않으므로 반 칸에 들지 않는 값(휴대폰의 `1,234,567건`)은 그 칸이 한 줄을 다 쓴다.
 */
export function MetricStrip({ label, cells }: { label: string; cells: MetricCell[] }) {
  return (
    <section aria-label={label} className="@container">
      <div className="flex flex-wrap gap-tile @3xl:flex-nowrap">
        {cells.map(({ key, value, detail, status, ...cell }) => (
          <StatCard key={key} {...cell} status={status} className="min-w-min flex-[1_1_calc(50%-0.5rem)] @3xl:flex-[1_1_0%]"
            value={status?.tone === 'warn' ? <span className="text-attn-text">{value}</span> : value}
            detail={detail ? <span className="wrap-anywhere">{detail}</span> : undefined} />
        ))}
      </div>
    </section>
  );
}

/**
 * '지금 상태' 덩어리(DESIGN.md §3.7 V7): 맨 위의 제목 없는 블록(장애 배너·장애 요약, 지표 띠)을 16px로 묶고, 뒤의 제목 있는 구역(children)과
 * 40px(`summary`) 띄운다. 구역 사이(32px)보다 넓어 제목 없는 수치가 다음 구역의 머리처럼 읽히지 않는다.
 * 블록이 없어도 같은 구조로 그려 children이 다시 마운트되지 않는다(장애가 생기고 풀릴 때 아래 구역의 조회가 다시 돌지 않는다).
 */
export function NowBlock({ now, children }: { now: ReactNode[]; children: ReactNode }) {
  const blocks = now.filter(Boolean);
  return (
    <div className="flex flex-col gap-summary">
      {blocks.length > 0 && <div className="flex flex-col gap-tile">{blocks}</div>}
      {children}
    </div>
  );
}
