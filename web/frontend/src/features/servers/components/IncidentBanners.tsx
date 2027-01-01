import { useKeptState } from '../../../hooks/useKeptState';
import { ContainerName, ListMore } from '../../../components/common';
import { Link } from 'react-router-dom';
import { StatusShape } from '../../../components/common/StatusShape';
import type { TargetIssue } from '../serverStatus';
import { ChevronRight } from 'lucide-react';

const ISSUE_LINK: Record<TargetIssue['kind'], string> = { monitor: '모니터 보기', container: '컨테이너 보기', app: '앱 보기', infrastructure: '인프라 보기', database: 'DB 보기', docker: 'Docker Collector 보기' };

/**
 * 장애 배너: 지금 장애인 대상마다 한 줄. 카드 면 + 앞의 장애 모양 + `crit-text` 글자다(DESIGN.md §3.1, 2026-12-22. 붉은 바탕·테두리 상자는 쓰지 않는다). 누르면 그 대상으로 간다. 이름은 말줄임하지 않고 줄을 바꾼다.
 * 서버 개요와 컨테이너 탭이 같은 배너를 쓴다. 글자는 서버 머리말의 원인과 같은 문장(TargetIssue.text)이다.
 * hover는 채움이 아니라 `모니터 보기`의 밑줄이다. 채움(`crit/15`)을 겹치면 12px `crit-text`가 라이트 4.47:1, Latte 4.31:1로 떨어졌다.
 */
export function IncidentBanners({ issues, limit = 3 }: { issues: TargetIssue[]; limit?: number }) {
  const [expanded, setExpanded] = useKeptState('incidents', false);
  const hidden = issues.length - limit;
  if (issues.length === 0) return null;
  return (
    <section aria-label="진행 중 장애" className="flex flex-col gap-label">
      {(expanded ? issues : issues.slice(0, limit)).map((issue) => (
        <Link key={`${issue.kind}-${issue.id}`} to={issue.to}
          className="surface-card group flex min-h-11.5 items-center gap-lead px-5 py-4">
          <StatusShape tone="error" />
          <span className="min-w-0 wrap-anywhere type-label text-crit-text"><ContainerName wrap name={issue.kind === 'container' ? issue.name : undefined} text={issue.text} /></span>
          {/* 셰브런 글리프의 오른쪽 여백만큼 당겨 배너의 좌우 안쪽 여백이 같아 보이게 한다. */}
          <span className="-mr-1 ml-auto inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap type-label-sm text-crit-text underline-offset-3 group-hover:underline">{ISSUE_LINK[issue.kind]}<ChevronRight /></span>
        </Link>
      ))}
      {hidden > 0 && <ListMore expanded={expanded} onToggle={() => setExpanded(value => !value)}
        label={expanded ? '접기' : `장애 ${hidden}건 더 보기`} />}
    </section>
  );
}
