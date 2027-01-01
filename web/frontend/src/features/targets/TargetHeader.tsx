import { useContext, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  DetailMeta, HeaderSlot, OverflowMenu, PageHeader, RefreshStatus, TimeRangePicker, Tooltip, type DetailMetaField, type GlobalTimeRange, type OverflowMenuItem,
} from '../../components/common';
import { ViewerLockContext } from '../../components/common/controlSize';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { useBreakpoint } from '../../hooks/useMediaQuery';
import { AppWindow, ArrowLeft, Container, type LucideIcon } from 'lucide-react';
import { ViewerLock } from '../../components/common/ViewerLock';

export type TargetConnectionKind = 'docker' | 'otel';

const KIND: Record<TargetConnectionKind, { label: string; icon: LucideIcon }> = {
  docker: { label: 'Docker Collector', icon: Container },
  otel: { label: 'OpenTelemetry', icon: AppWindow },
};

export interface TargetConnection {
  kind: TargetConnectionKind;
  /** 방식 뒤에 붙는 짧은 설명: Docker 환경 이름, 받는 신호, 체크 방식과 간격. */
  detail?: ReactNode;
  /** 방식마다 하나: 데이터를 더하거나 연결을 고치는 곳으로 간다. */
  action?: { label: string; to?: string; onClick?: () => void; disabled?: boolean; menu?: OverflowMenuItem[] };
}

interface RefreshProps {
  updatedAt: Date | null;
  /** 지난 시간을 보고 있다(RefreshStatus). */
  past?: boolean;
  /** 가장 최근 갱신에서 일부라도 불러오지 못했다(`갱신 실패 · 마지막 갱신 …`). */
  failed?: boolean;
  onRefresh: () => void;
  refreshing?: boolean;
  autoRefresh: boolean;
  onAutoRefreshChange: (enabled: boolean) => void;
}

/**
 * 대상(업타임 모니터, 직접 연결 앱, Docker 서비스) 상세의 머리말 하나(DESIGN.md §4.7 대상 상세). 연결 방식과 상관없이 같은 모양이다:
 * 제목 → 상태 줄, 제목 줄 오른쪽에 주 조작과 더보기, 머리말 오른쪽 칸에 기간 선택.
 * 좁은 화면의 갱신 상태는 기간 선택과 같은 44px 한 줄(없으면 복귀 링크와 같은 줄)이다.
 */
export function TargetHeader({ title, crumbs, back: backLink, status, connection, fields, fieldsLabel, actions, range, longRange, refresh }: {
  title: string;
  /** 위 단계들(마지막이 복귀 링크). 제목은 이 뒤에 붙는다. */
  crumbs: { label: string; to: string }[];
  /** 좁은 화면의 복귀 링크. 목록(검색·보기 방식 포함)에서 열었으면 그 목록이다. 없으면 크럼의 마지막 단계다. */
  back?: { label: string; to: string };
  status: ReactNode;
  /** 없으면(업타임 모니터) 상태 줄이 주소·방식과 그것을 고치는 조작까지 말한다. */
  connection?: TargetConnection;
  fields?: DetailMetaField[];
  fieldsLabel?: string;
  actions?: ReactNode;
  /** 이 화면이 보는 시간. 없으면 기간 고르기를 두지 않는다. */
  range?: GlobalTimeRange;
  /** 서버 자원의 탭이다. 기간을 1년까지 고른다. */
  longRange?: boolean;
  refresh: RefreshProps;
}) {
  useBreadcrumb([...crumbs, { label: title }]);
  const back = backLink ?? crumbs[crumbs.length - 1];
  // 목록에서 열었으면 넓은 화면에서도 그 목록(검색·보기 방식 포함)으로 돌아가는 링크를 상단 바 오른쪽에 둔다. 크럼은 위치만 말하고
  // 목록의 상태를 모른다. 상단 바에 두면 본문의 높이를 쓰지 않는다.
  const desktop = useBreakpoint('lg');
  const linkClass = 'inline-flex min-h-11 items-center gap-1.5 type-control text-text-muted transition-colors hover:text-text';
  const refreshStatus = <RefreshStatus {...refresh} />;
  return (
    <header>
      {/* 넓은 화면의 상단 줄 오른쪽: 갱신 상태 → 기간 → 목록 복귀(G안). */}
      <HeaderSlot>
        {/* 지난 시간의 이름(`12월 31일 22:10 ~ 1월 1일 09:51`)이 길어 크럼의 이름이 잘리므로, 그동안 갱신은 짧은 꼴이고 복귀 링크는 화살표만 둔다. */}
        <RefreshStatus {...refresh} short={refresh.past} />
        {range && <TimeRangePicker size="sm" value={range} long={longRange} />}
        {backLink && <Tooltip content={refresh.past ? backLink.label : undefined}>
          <Link to={backLink.to} className={`${linkClass} sm:min-h-6`}><ArrowLeft /><span className={refresh.past ? 'sr-only' : undefined}>{backLink.label}</span></Link>
        </Tooltip>}
      </HeaderSlot>
      {/* 좁은 화면(lg 미만)의 첫 줄: 복귀 링크와, 그 오른쪽 끝에 연결 방식(아이콘 + 방식 + 조작)을 한 줄로 둔다. 연결 줄을 따로 두면
          탭 줄이 52px 더 내려갔다(2026-11-21). 세부(환경 이름, 모니터 주소)는 상태 줄 아래에 둔다. 갱신 상태는 기간 선택과
          같은 줄이고, 기간 선택이 없는 대상은 연결 방식 대신 이 줄에 둔다. */}
      {/* 자리가 모자라면 오른쪽 묶음이 통째로 다음 줄로 간다(ServerHeader와 같다). 복귀 링크의 이름(긴 서버 이름)은 자르지 않고 줄을 바꾼다. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 lg:hidden">
        <Link to={back.to} className={`${linkClass} min-w-0`}>
          <ArrowLeft /><span className="min-w-0 wrap-anywhere">{back.label}</span>
        </Link>
        {range && connection ? <ConnectionLine connection={connection} compact /> : refreshStatus}
      </div>
      <PageHeader
        title={title}
        container={connection?.kind === 'docker'}
        meta={
          <DetailMeta
            collapsed
            collapseLabel={fieldsLabel}
            inlineSummary={connection?.kind === 'otel'}
            // 모니터와 컨테이너는 제목 아래 한 줄이다. 컨테이너의 연결 줄은 접힌 정보 안에 든다.
            oneLine={connection?.kind !== 'otel'}
            status={status}
            // 좁은 화면에서 복귀 링크 줄에 연결 방식이 있으면(기간 선택이 있는 대상) 여기에는 세부(모니터 주소, 환경 이름)만 둔다.
            // 세부를 빼면 1024px 아래에서 모니터 주소를 볼 곳이 없었다. 복귀 링크 줄이 갱신 상태를 갖는 대상은 연결 줄 전체를 둔다.
            connection={connection && (range
              ? <>
                  <div className="max-lg:hidden"><ConnectionLine connection={connection} /></div>
                  {connection.detail && <p className="wrap-anywhere type-caption text-text-muted lg:hidden">{connection.detail}</p>}
                </>
              : <ConnectionLine connection={connection} />)}
            fields={fields}
          />
        }
        actions={actions}
        // 좁은 화면은 기간과 갱신이 44px 한 줄이다(각각 한 줄이면 탭이 y≈490에서 시작했다, 2026-12-18 점검). 갱신은 짧은 꼴(`● 8초 전`, `자동`)이고,
        // 기간 칸의 좌우 여백을 줄여 390px에 함께 들어간다. 더 좁으면 갱신이 다음 줄로 내려간다.
        aside={range && !desktop && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TimeRangePicker value={range} long={longRange} />
            <RefreshStatus {...refresh} short />
          </div>
        )}
      />
    </header>
  );
}

// 데스크톱에서는 줄 높이(20px) 그대로다: 24px이면 `연결 추가`가 있는 대상만 연결 줄이 커져 탭 줄이 6px 내려갔다(2026-12-19).
// 누르는 영역은 가상 요소로 위아래 4px씩 넓힌다.
const TEXT_ACTION = "relative inline-flex min-h-11 shrink-0 items-center text-text link-underline sm:min-h-5 sm:after:absolute sm:after:inset-x-0 sm:after:-inset-y-1 sm:after:content-['']";

/** 상태 줄·연결 줄의 글자 조작(`수정`). 읽기 전용 계정이면 감싼 ViewerLock의 이유로 꺼지되 포커스와 이름이 남는다. */
export function HeaderTextAction({ label, onClick, disabled }: { label: string; onClick?: () => void; disabled?: boolean }) {
  const locked = useContext(ViewerLockContext);
  return (
    <Tooltip content={locked}><button type="button" onClick={locked ? undefined : onClick} disabled={locked ? undefined : disabled} aria-disabled={locked !== undefined || undefined}
      className={`${TEXT_ACTION} cursor-pointer disabled:cursor-not-allowed disabled:text-text-faint aria-disabled:cursor-not-allowed aria-disabled:text-text-faint`}>{label}</button></Tooltip>
  );
}

/** 연결 방식 한 줄. `compact`는 좁은 화면의 복귀 링크 줄 오른쪽에 들어가는 꼴이다: 세부 없이 아이콘·방식·조작만. */
function ConnectionLine({ connection, compact = false }: { connection: TargetConnection; compact?: boolean }) {
  const kind = KIND[connection.kind];
  const action = connection.action;
  return (
    <p data-connection={connection.kind} className={`flex min-w-0 items-center gap-x-3 gap-y-1 type-caption-stack text-text-muted ${compact ? 'justify-end' : 'flex-wrap'}`}>
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <kind.icon />
        {/* 좁은 화면에서는 "연결"을 화면 낭독기에만 읽힌다: 아이콘과 방식 이름이 같은 말을 한다. */}
        <span className={compact ? 'sr-only' : ''}>연결 </span><span className="whitespace-nowrap text-text">{kind.label}</span>
      </span>
      {!compact && connection.detail && <span className="min-w-0 wrap-anywhere">{connection.detail}</span>}
      {action && (action.menu
        ? <OverflowMenu items={action.menu} label={action.label} textTrigger={TEXT_ACTION} />
        : action.to
        ? <Link to={action.to} className={TEXT_ACTION}>{action.label}</Link>
        : <ViewerLock><HeaderTextAction label={action.label} onClick={action.onClick} disabled={action.disabled} /></ViewerLock>)}
    </p>
  );
}
