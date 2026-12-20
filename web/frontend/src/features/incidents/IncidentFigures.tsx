import { Stat } from '../../components/common';
import { formatClock, formatDuration } from '../../utils/incidentFormat';

/**
 * 장애 요약(제목 없는 '지금 상태' 블록): 대상이 장애인 동안 본문 맨 위에 둔다. 이번 장애의 두 값(장애 지속 · 마지막 정상 응답), 그 아래
 * 원인 한 줄(13/500 `text-text`, 화면에서 원인 문장은 여기 한 번이다), 그 아래 중립 메타 한 줄(재시작·7일 장애 수)이다.
 * 컨테이너 개요와 업타임 모니터 상세가 쓴다(DESIGN.md §4.7 장애 우선 배치). 테두리 카드가 아니다: 카드 안쪽 16px 때문에 수치가
 * 바로 아래 업타임 수치와 다른 세로선에 섰다(2026-12-19). 붉은 바탕·좌측 보더도 쓰지 않는다.
 */
export function IncidentFigures({ durationSec, startedAt, cause, meta }: {
  /** 진행 중 장애를 모르면(기록 조회 실패) 없다. 두 값이 `-`다. */
  durationSec?: number;
  startedAt?: string;
  cause?: string;
  meta?: string;
}) {
  return (
    <section aria-label="장애 현황" className="flex flex-col gap-label">
      <div className="flex flex-wrap gap-x-6 gap-y-label">
        <Stat label="장애 지속" value={<span className="tabular-nums text-crit-text">{durationSec !== undefined ? formatDuration(durationSec) : '-'}</span>} />
        <Stat label="마지막 정상 응답" value={<span className="tabular-nums">{startedAt ? formatClock(startedAt, true) : '-'}</span>} />
      </div>
      {cause && <p className="wrap-anywhere type-label text-text">{cause}</p>}
      {meta && <p className="type-label tabular-nums text-text-muted">{meta}</p>}
    </section>
  );
}
