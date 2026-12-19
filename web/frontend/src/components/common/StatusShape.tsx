import { useId } from 'react';
import type { StatusMark, StatusTone } from './statusTone';

// G안의 상태 표시: 색만이 아니라 모양으로도 갈린다(장애 네모, 확인 필요 세모, 정상 동그라미, 대기 점선 동그라미).
// 색각이상이나 흑백 인쇄에서도 장애와 정상을 가린다. 색은 채움 토큰(crit·attn·ok·wait)이다.
// mark는 대기·정상 칸 안의 다른 사정이다: 일시정지 두 막대, 점검 빗금 네모(90일 띠의 점검 칸), 회복 초록 고리.
// muted는 개수 0인 필터처럼 그 상태가 지금 없다는 표시다. 모양은 그대로 두고 색만 흐린 글자색으로 뺀다.
export function StatusShape({ tone, mark, muted, label, size = 10 }: { tone: StatusTone; mark?: StatusMark; muted?: boolean; label?: string; size?: 8 | 10 }) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  const color = (token: string) => (muted ? 'var(--text-faint)' : `var(${token})`);
  // 무늬 id는 그림마다 따로다. 같은 id를 나누면 첫 그림이 숨었을 때(display:none) 나머지도 무늬를 잃는다.
  const hatch = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" className="shrink-0" {...a11y}>
      {mark === 'paused' ? <>
        <rect x="1.5" y="1" width="2.6" height="8" rx="0.8" fill={color('--wait')} />
        <rect x="5.9" y="1" width="2.6" height="8" rx="0.8" fill={color('--wait')} />
      </> : mark === 'maintenance' ? <>
        <defs>
          <pattern id={hatch} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="1.4" height="3" fill={color('--wait')} />
          </pattern>
        </defs>
        <rect x="1" y="1" width="8" height="8" rx="1.5" fill={`url(#${hatch})`} stroke={color('--wait')} strokeWidth="1" />
      </> : mark === 'recovered' ? <>
        <circle cx="5" cy="5" r="4" fill="none" stroke={color('--ok')} strokeWidth="1.5" />
        <circle cx="5" cy="5" r="1.6" fill={color('--ok')} />
      </> : <>
        {tone === 'error' && <rect x="0.5" y="0.5" width="9" height="9" rx="2" fill={color('--crit')} />}
        {/* 세모는 넓이가 같아 보이게 상자를 거의 다 쓰고, 무게중심이 아래로 처져 보이지 않게 위로 올린다. */}
        {tone === 'warn' && <path d="M5 .1 9.9 8.8H.1Z" fill={color('--attn')} />}
        {tone === 'healthy' && <circle cx="5" cy="5" r="4.5" fill={color('--ok')} />}
        {tone === 'idle' && <circle cx="5" cy="5" r="3.8" fill="none" stroke={color('--wait')} strokeWidth="1.4" strokeDasharray="2 1.5" />}
      </>}
    </svg>
  );
}

// 끝난 장애의 표시: 흐린 빈 동그라미. 대기(점선)와 다른 모양이다: 끝난 장애는 기다리는 것이 아니다(개요의 최근 장애, 컨테이너 탭의 장애 이력).
export function ResolvedMark({ size = 10 }: { size?: 8 | 10 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" aria-hidden="true" className="shrink-0 text-text-faint">
      <circle cx="5" cy="5" r="4" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
