import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { connectionText } from '../serverText';
import { ContainerName, DetailMeta, HeaderSlot, IconButton, OverflowMenu, PageHeader, RefreshStatus, StatusLight, Tooltip, type OverflowMenuItem } from '../../../components/common';
import { SERVERS_PATH, serverPath, versionsPath } from '../serverPaths';
import { STATE_LABEL, type ServerRow } from '../serverStatus';
import { ArrowLeft, ChevronRight, Settings } from 'lucide-react';
import { MaintenanceNote } from '../../maintenance/MaintenanceNote';
import { ViewerLock } from '../../../components/common/ViewerLock';

// 넓은 화면은 세로선으로 나눈 한 줄이고 줄을 바꾸지 않는다(줄이 넘치면 세로선이 다음 줄 맨 앞에 남았다). 좁은 화면은 항목마다 한 줄이다.
const META_ITEM = 'min-w-0 type-caption text-text-muted max-md:basis-full md:border-l md:border-border-strong md:pl-3';
// 원인 글자의 누르는 높이: 줄 상자(16px)는 그대로 두고 의사 요소로 터치 44px, 그 밖 24px을 만든다. 줄 높이를 키우면 상태 줄 간격이 들쭉날쭉했다.
const CAUSE = "relative min-w-0 type-caption before:absolute before:inset-x-0 before:-inset-y-3.5 before:content-[''] sm:before:-inset-y-1 md:truncate";

export function ServerHeader({ row, onRefresh, refreshing, onSettings, updatedAt, refreshFailed, past, autoRefresh, onAutoRefreshChange, docker }: {
  row: ServerRow;
  onRefresh: () => void;
  /** 서버 데이터를 다시 불러오는 중이다. 새로고침이 회전하고 눌리지 않는다. */
  refreshing: boolean;
  onSettings: () => void;
  /** 서버 데이터를 마지막으로 성공해서 불러온 시각 */
  updatedAt: Date | null;
  /** 가장 최근 갱신에서 일부라도 불러오지 못했다(`갱신 실패`). */
  refreshFailed?: boolean;
  /** 지난 시간을 보고 있다(useRangeRefresh). */
  past: boolean;
  autoRefresh: boolean;
  onAutoRefreshChange: (enabled: boolean) => void;
  /** Docker Collector가 있는 서버의 조작(ADR 0012): 설치 전의 설치 명령과 `Docker Collector 관리` 메뉴(다시 설치, API Key, 상세 수집, 비활성화). */
  docker?: { primary: ReactNode; menuItems: OverflowMenuItem[] };
}) {
  const { pathname } = useLocation();
  const refreshStatus = <RefreshStatus updatedAt={updatedAt} past={past} failed={refreshFailed} onRefresh={onRefresh} refreshing={refreshing} autoRefresh={autoRefresh} onAutoRefreshChange={onAutoRefreshChange} />;
  // 원인이 연결 줄과 같은 말이면(`Docker Collector 설치 대기`, `연결한 대상 없음`) 한 번만 쓴다.
  // 장애의 원인은 개요·컨테이너 탭의 장애 배너 한 곳에만 쓴다(DESIGN.md §4.7 장애 우선 배치). 머리말에도 쓰면 배너 바로 위에서
  // 같은 문장을 두 번 읽었다. 배너가 없는 확인 필요·대기의 까닭(`메모리 72.8%(기준 70%)`, `인프라 확인 불가`)은 여기 남는다.
  const cause = row.state !== 'error' && row.cause && row.cause.text !== connectionText(row) ? row.cause : undefined;
  // 원인 대상을 이미 보고 있으면 같은 화면으로 가는 링크를 두지 않는다.
  // 대상(모니터, 앱)은 자기 페이지가 있어 서버 화면에서 원인 대상을 보는 경우는 인프라 탭뿐이다. 그 탭에서는 링크를 두지 않는다.
  const causeLink = cause?.to && cause.to !== pathname ? cause.to : undefined;
  const overview = serverPath(row.server.id);
  const issueTabs: Partial<Record<(typeof row.issues)[number]['kind'], 'uptime' | 'infrastructure' | 'containers'>> = { monitor: 'uptime', infrastructure: 'infrastructure', container: 'containers' };
  const incidents = row.issues.filter(issue => issue.state === 'error');
  const causesHere = pathname === overview || (incidents.length > 0 && incidents.every(issue => {
    const tab = issueTabs[issue.kind];
    return tab !== undefined && pathname === serverPath(row.server.id, tab);
  }));
  const causeAt = row.state === 'error' && !causesHere ? overview : undefined;
  return (
    <header>
      {/* 넓은 화면의 갱신 상태는 상단 줄 오른쪽이다(G안, 메뉴 첫 화면과 같은 자리). */}
      <HeaderSlot>{refreshStatus}</HeaderSlot>
      {/* 데스크톱은 AppHeader 크럼이 이 역할을 한다 (DESIGN.md §3.4). 좁은 화면에서는 복귀 링크와 같은 줄의 오른쪽 끝에 갱신 상태를
          둔다 — 상태 줄 아래로 흘러 한 줄을 더 쓰던 것을 줄였다(2026-11-20 점검 B1). 넓은 화면은 상태 줄의 오른쪽 끝이다. */}
      {/* 자리가 모자라면(320px) 갱신 상태가 통째로 다음 줄로 간다. 한 줄에 우겨 넣으면 복귀 링크가 두 줄로, 갱신 상태가 세 줄로 쪼개졌다. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 lg:hidden">
        <Link to={SERVERS_PATH} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap type-control text-text-muted transition-colors hover:text-text">
          <ArrowLeft />서버 목록
        </Link>
        {refreshStatus}
      </div>
      {/* 조작은 모든 폭에서 서버 이름과 같은 줄의 오른쪽이다. 이름이 길면 이름이 줄을 바꾸고 버튼은 줄지 않는다.
          버튼만 있는 줄이 탭과 본문을 밀어냈다(모바일에서는 상태 줄 아래 한 줄을 따로 썼다). 이름을 말줄임하던 때는
          320px에서 `staging-…`만 남았고, 툴팁은 키보드·터치로 열리지 않았다(2026-12-05 점검). */}
      <PageHeader
        title={row.server.name}
        compactActions
        meta={<>
          {row.server.description && (
            <Tooltip content={row.server.description} overflow><p className="mb-2 line-clamp-2 wrap-anywhere type-body text-text-muted">{row.server.description}</p></Tooltip>
          )}
          <DetailMeta
            status={<span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 md:flex-nowrap">
              {/* 상태는 어느 탭에서나 맨 앞 같은 자리다. 장애의 원인은 개요(Docker 서버는 컨테이너 탭도)의 배너 한 곳이고,
                  다른 탭에서는 줄 끝의 `원인 보기 ›`가 그 배너로 간다. 2026-12-18까지는 상태 바로 뒤에 붙어 있어
                  그 탭에서만 뒤 항목(연결 방식)이 오른쪽으로 64px 밀렸다. 배너가 있는 탭에서는 바로 아래라 링크를 두지 않는다. */}
              <StatusLight tone={row.state} label={STATE_LABEL[row.state]} pulse={row.state === 'error' || Boolean(causeAt)} />
              {/* 원인은 좁은 화면에서 줄을 바꾸고, 넓은 화면의 한 줄에서는 먼저 줄어든다. 잘리면 힌트(hover·포커스·탭)로 전체를 읽는다. */}
              {cause && <Tooltip content={cause.text} overflow>{causeLink
                ? <Link to={causeLink} className={`${CAUSE} text-text link-underline`}><ContainerName wrap name={cause.container} text={cause.text} /></Link>
                : <span className={`${CAUSE} text-text-muted`}><ContainerName wrap name={cause.container} text={cause.text} /></span>}</Tooltip>}
              {/* 연결 방식과 대상 수. 수집 중인 기능은 바로 아래 탭이 말한다. */}
              <span className={META_ITEM}>{connectionText(row)}</span>
              <span className={META_ITEM}><Link to={versionsPath(row.server.id)} className="relative link-underline before:absolute before:inset-x-0 before:-inset-y-3.5 before:content-[''] sm:before:-inset-y-1">버전 보기</Link></span>
              {causeAt && <Link to={causeAt} className="relative inline-flex shrink-0 items-center type-caption text-text link-underline before:absolute before:inset-x-0 before:-inset-y-3.5 before:content-[''] sm:before:-inset-y-1">
                <span className="sr-only">{STATE_LABEL[row.state]} </span>원인 보기<ChevronRight aria-hidden="true" className="size-3.5" />
              </Link>}
            </span>}
          />
          {/* 서버 상태(장애·정상)를 바꾸지 않고 따로 한 줄이다: 장애인데 알림이 오지 않는 까닭을 말한다. 상태 줄에 넣으면 원인이 먼저 잘렸다. */}
          {row.server.maintenance && <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 type-caption text-text-muted">
            <StatusLight tone="idle" mark="maintenance" label="점검 중" />
            <MaintenanceNote maintenance={row.server.maintenance} />
          </p>}
        </>}
      >
        {/* 누구나 아는 아이콘이라 라벨 없이 둔다. 이름은 툴팁과 aria-label이 맡는다. 새로고침은 상태 줄의 갱신 시각 옆에 있다. */}
        {docker?.primary}
        <ViewerLock><IconButton icon={Settings} label="서버 설정" tone="quiet" onClick={onSettings} /></ViewerLock>
        {/* 서버 설정 옆이라 `더보기`로는 무엇의 조작인지 모른다. 이름이 범위를 말한다. */}
        {docker && docker.menuItems.length > 0 && <OverflowMenu label="Docker Collector 관리" items={docker.menuItems} />}
      </PageHeader>
    </header>
  );
}
