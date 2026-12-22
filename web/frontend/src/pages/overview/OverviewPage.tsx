import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ButtonLink, EmptyState, List, ListMore, ListRow, LoadErrorBanner, NoValue, PageHeader, RefreshStatus, Section, Stat } from '../../components/common';
import { Skeleton } from '../../components/skeleton';
import { ResolvedMark, StatusShape } from '../../components/common/StatusShape';
import { STATUS_TEXT, type StatusTone } from '../../components/common/statusTone';
import { AdminOnly, useIsAdmin } from '../../contexts/AuthContext';
import { api, type LogServiceSummary, type ServiceHistoryPoint, type TimelineIncident, type UptimeMonitor } from '../../services/api';
import { formatDuration, formatIncidentTime, withUnit } from '../../utils/incidentFormat';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useSpinAction } from '../../hooks/useSpinAction';
import { ALL_LOGS_PATH, NEW_SERVER_PATH, SERVERS_PATH, monitorPath, serverPath } from '../../features/servers/serverPaths';
import { STATE_LABEL, withThreshold, type ServerRow } from '../../features/servers/serverStatus';
import { partialFailureMessage, useServers } from '../../features/servers/useServers';
import { SameHostSuggestions } from '../../features/servers/components/SameHostSuggestions';
import { UptimeStrip } from '../../features/uptime/components/UptimeStrip';
import { UptimePeriodHead } from '../../features/uptime/components/UptimePeriodHead';
import { worstBuckets } from '../../features/uptime/uptimeBuckets';
import { useMonitorBuckets } from '../../features/uptime/useMonitorBuckets';
import { UPTIME_STATE_LIGHT, UPTIME_STATE_MARK, uptimeState } from '../../features/uptime/uptimeState';
import { incidentTone } from '../../features/incidents/ackText';
import { uptimeText } from '../../features/uptime/monitorKind';
import { ChevronRight, CircleCheck, Plus, Radar, RefreshCwOff } from 'lucide-react';
import { LEVEL_MARK, levelRect } from '../../components/charts/levelMarks';

type Buckets = Record<string, ServiceHistoryPoint[]>;

/** 업타임 모니터 목록에 먼저 보이는 수. 나머지는 그 자리에서 펼친다. */
const MONITOR_PREVIEW = 6;
/** 최근 장애를 한 번에 받는 수. 이만큼 왔으면 7일 동안 더 있을 수 있다. */
const TIMELINE_LIMIT = 6;

const SOURCE_LABELS: Record<string, string> = { timeline: '장애 이력', logs: '오류 로그' };
const STATE_ORDER: Record<StatusTone, number> = { error: 0, warn: 1, idle: 2, healthy: 3 };

// 메시지가 없는 장애의 제목. 원인 문구(`응답 없음`, §5.4)와 같은 말이다.
const episodeTitle = (episode: TimelineIncident) => episode.message || (episode.source === 'uptime' ? '업타임 응답 없음' : '컨테이너 응답 없음');
const serverPrefix = (id: string) => `${serverPath(id)}/`;
/** 모두 있을 때 가장 이른 시각. 하나라도 없으면 null(아직 다 불러온 적이 없다). */
const earliest = (...times: (Date | null)[]) => (times.every(Boolean) ? (times as Date[]).reduce((a, b) => (a < b ? a : b)) : null);

/**
 * 요약 띠: 테두리 하나에 칸 넷(DESIGN.md §4.8). 휴대폰부터 2×2, `xl`부터 한 줄이다. 한 칸씩 쌓으면 휴대폰 첫 화면 449px를 차지했다.
 * 칸 사이 선은 칸이 긋는다: 왼쪽 열의 오른쪽 선, 첫 줄의 아래 선, 한 줄일 때는 마지막 칸을 뺀 오른쪽 선.
 */
const STRIP = 'grid grid-cols-2 overflow-hidden rounded-lg border border-border bg-surface xl:grid-cols-4';
const TILE = 'min-w-0 border-border p-4 odd:border-r [&:nth-child(-n+2)]:border-b xl:border-r xl:last:border-r-0 xl:[&:nth-child(-n+2)]:border-b-0';

export function OverviewPage() {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<TimelineIncident[]>([]);
  const [logSummary, setLogSummary] = useState<LogServiceSummary[] | null>(null);
  const [showAllMonitors, setShowAllMonitors] = useState(false);
  // loadedAt: 이력·로그 조회가 한 번 끝났다(성공이든 실패든, 스켈레톤을 거둔다). okAt: 둘 다 마지막으로 성공한 시각.
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [okAt, setOkAt] = useState<Date | null>(null);
  const [retrying, setRetrying] = useState(false);
  // 마지막 조회를 사람이 시작했나(첫 조회, 새로고침, 다시 시도). 30초 자동 갱신이면 false다.
  const [byUser, setByUser] = useState(true);
  const [bannerOn, setBannerOn] = useState(false);
  const pendingLoad = useRef<Promise<void> | null>(null);
  const isAdmin = useIsAdmin();
  // 서버와 직접 대상의 상태는 서버 목록과 같은 훅과 판정을 쓴다. 따로 계산하면 개요와 서버 목록이 어긋난다.
  // 오류 로그는 요약 띠의 시간별 막대까지 필요해 아래 load가 직접 불러온다(서버별 합계만 주는 훅의 로그 요약은 끈다).
  const servers = useServers({ logSummary: false, includeDocker: true });
  const { poll, refresh: refreshServers } = servers;

  const monitors = useMemo(() => servers.rows.flatMap((row) => row.targets.monitors.map((monitor) => ({ monitor, row }))), [servers.rows]);
  const { buckets, failed: bucketFailures, updatedAt: bucketsAt, reload: reloadBuckets } = useMonitorBuckets(monitors.map(({ monitor }) => monitor.id));

  const load = useCallback(() => {
    // 다시 시도와 수동·자동 갱신이 겹쳐도 같은 조회가 끝나기를 기다린다.
    if (pendingLoad.current) return pendingLoad.current;
    pendingLoad.current = (async () => {
      const [timelineResult, logResult] = await Promise.allSettled([api.getIncidentTimeline(7, TIMELINE_LIMIT), api.getLogSummary()]);
      const failed: string[] = [];
      if (timelineResult.status === 'fulfilled') setTimeline(timelineResult.value ?? []); else failed.push('timeline');
      if (logResult.status === 'fulfilled') setLogSummary(logResult.value ?? []); else failed.push('logs');
      setFailedSources(failed);
      setLoadedAt(new Date());
      if (failed.length === 0) setOkAt(new Date());
    })().finally(() => { pendingLoad.current = null; });
    return pendingLoad.current;
  }, []);
  const loadAll = useCallback(() => Promise.all([load(), refreshServers(), reloadBuckets()]).then(() => undefined), [load, refreshServers, reloadBuckets]);

  const retry = async () => {
    setByUser(true);
    setRetrying(true);
    try {
      await loadAll();
    } finally {
      setRetrying(false);
    }
  };

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [load]);
  const [autoRefresh, setAutoRefresh] = useState(true);
  useAutoRefresh(() => { setByUser(false); void load(); poll(); void reloadBuckets(); }, 30_000, autoRefresh);
  // 직접 누른 새로고침만 아이콘을 돌린다 — 30초 자동 갱신마다 버튼을 비활성으로 깜빡이지 않게 (상세 화면과 같은 방식).
  const { spinning, trigger: handleRefresh } = useSpinAction(() => { setByUser(true); void loadAll(); });

  // 서버 목록 자체나 대상 목록(업타임, 앱, 인프라, 메트릭 임계값)을 불러오지 못했다.
  const serverFailures = [...(servers.error ? ['서버'] : []), ...servers.failed.map((item) => item.label)];
  // 개요가 직접 불러오는 것. 이전에 불러온 기록을 보이고 있으면 stale이다.
  const ownFailures = [
    ...failedSources.map((source) => ({ label: SOURCE_LABELS[source] ?? source, stale: source === 'timeline' ? timeline.length > 0 : logSummary !== null })),
    ...(bucketFailures.size > 0 ? [{ label: '업타임 기록', stale: false }] : []),
  ];
  const failing = serverFailures.length > 0 || ownFailures.length > 0;
  // 상태 소스가 하나라도 실패하면 "이상 없음"을 단정할 수 없다. 이력·로그만 실패한 경우는 현재 상태 판단과 무관하다.
  const statusUnknown = serverFailures.length > 0;
  // 서버 목록을 한 번도 불러오지 못했다: 행이 없는 것은 "서버 없음"이 아니라 "모름"이다(모니터 목록도 서버 행에서 나온다).
  const noServerList = !servers.loaded;
  const monitorsUnknown = noServerList || servers.failed.some((item) => item.label === '업타임' && !item.stale);
  const timelineFailed = failedSources.includes('timeline');
  // 머리글의 갱신 표시는 모두 성공한 마지막 시각이다. 하나라도 실패하면 `갱신 실패`를 보인다.
  const refreshedAt = earliest(okAt, servers.updatedAt, bucketsAt);

  // 실패 배너는 첫 조회와 사람이 누른 새로고침·다시 시도에서만 새로 생긴다. 자동 갱신이 실패하면 머리말의 `갱신 실패`가 알리고,
  // 본문을 92px 밀어내는 배너를 30초마다 끼워 넣지 않는다. 한 번 생긴 배너는 실패가 풀릴 때까지 남는다.
  if (!failing && bannerOn) setBannerOn(false);
  if (failing && !bannerOn && byUser) setBannerOn(true);

  // 이력의 대상 주소(`/servers/:id/…`, 컨테이너도 서버 아래다)로 부모 서버의 이름을 붙인다.
  const withParent = useCallback((name: string, path: string) => {
    const [, section, rawId = ''] = path.split('?')[0].split('/');
    const id = decodeURIComponent(rawId);
    const parent = section === 'servers' ? servers.rows.find((row) => row.server.id === id)?.server.name : undefined;
    return parent && parent !== name ? `${parent} / ${name}` : name;
  }, [servers.rows]);

  // 살펴볼 서버: 장애·확인 필요 서버만. 대기(연결 전·일시정지)는 넣지 않는다(상태 칩의 `확인 필요` 수와 어긋나지 않게). 상태 → 이름 순.
  const attention = useMemo(() => servers.rows
    .filter((row) => row.state === 'error' || row.state === 'warn')
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.server.name.localeCompare(b.server.name, 'ko')), [servers.rows]);
  // 장애 수는 사이드바 배지와 같은 판정이다(대상의 장애를 센다).
  const outageCount = servers.rows.reduce((sum, row) => sum + row.issues.filter((issue) => issue.state === 'error').length, 0);
  // 규칙 위반(source `rule`)은 최근 장애 목록에만 든다. 요약 띠와 살펴볼 서버는 서버 판정(issues)이 이미 센다.
  const activeEpisodes = timeline.filter((episode) => episode.active && episode.source !== 'rule');

  const sortedMonitors = useMemo(() => [...monitors].sort((a, b) =>
    STATE_ORDER[UPTIME_STATE_LIGHT[uptimeState(a.monitor)][0]] - STATE_ORDER[UPTIME_STATE_LIGHT[uptimeState(b.monitor)][0]]
    || a.monitor.name.localeCompare(b.monitor.name, 'ko')), [monitors]);
  if (showAllMonitors && sortedMonitors.length <= MONITOR_PREVIEW) setShowAllMonitors(false);
  const shownMonitors = showAllMonitors ? sortedMonitors : sortedMonitors.slice(0, MONITOR_PREVIEW);

  // 첫 로드에만 스켈레톤을 보인다 — 대상이 0개인 상태에서 30초마다 다시 깜빡이지 않게.
  const loading = !loadedAt || (!servers.loaded && !servers.error);
  const total = servers.rows.length;
  // 조회 실패로 0건이 된 것을 "대상 없음"으로 오인해 온보딩을 띄우지 않는다.
  const empty = !loading && total === 0 && !statusUnknown;

  // 늘 같은 자리에 있는 낭독 문장 하나. 불러오는 동안과 불러온 뒤에 글자만 바뀐다(새로 생기는 live 영역은 읽히지 않기 쉽다).
  // 살펴볼 서버 수나 실패가 바뀔 때만 읽힌다(텍스트가 같으면 다시 알리지 않는다).
  const live = loading ? '개요를 불러오는 중'
    : noServerList ? '서버 상태 확인 불가'
    : `장애 ${outageCount}건, 살펴볼 서버 ${attention.length}개${statusUnknown ? ', 일부 상태 확인 불가' : failing ? ', 일부 정보 확인 불가' : ''}`;

  // 배너 하나가 무엇을 모르는지 모두 말한다. 서버 목록이 실패하면 서버 목록 화면과 같은 제목과 원인이다.
  const partial = partialFailureMessage([...servers.failed, ...ownFailures]);
  const banner = servers.error
    ? { title: noServerList ? '서버 목록을 불러오지 못했습니다' : '서버 목록을 새로 불러오지 못했습니다',
      message: [noServerList ? servers.error : `이전에 불러온 정보입니다. ${servers.error}`, partial].filter(Boolean).join(' ') }
    : { title: '일부 정보를 불러오지 못했습니다', message: partial };

  return (
    <div className="page-stack" aria-busy={loading || undefined}>
      <PageHeader menu
        title="개요"
        titleNote={total > 0 ? `서버 ${total.toLocaleString()}대` : undefined}
        // 갱신 상태는 상세 화면과 같은 RefreshStatus다. 메뉴 화면이라 데스크톱은 AppHeader로 간다. 불러오는 동안은 같은 폭의 자리다.
        // 서버가 없음을 확인했으면 갱신할 것이 없다: 첫 행동(서버 추가)보다 조작 줄이 먼저 보이지 않게 숨긴다.
        meta={loading ? <Skeleton className="h-4 w-36" /> : empty && !failing ? undefined : <RefreshStatus updatedAt={refreshedAt} failed={failing} onRefresh={handleRefresh} refreshing={spinning}
          autoRefresh={autoRefresh} onAutoRefreshChange={setAutoRefresh} />}
      >
        {/* quiet 버튼의 글자가 오른쪽 정렬선에 닿게 패딩만큼 펼친다(hover 채움은 표처럼 선 밖으로 나간다). */}
        {!loading && !empty && <ButtonLink to={SERVERS_PATH} variant="quiet" className="-me-3">서버 전체 보기<ChevronRight /></ButtonLink>}
      </PageHeader>
      <p className="sr-only" role="status">{live}</p>

      {loading ? <OverviewSkeleton /> : (
        <>
          {/* 실패 문구를 담은 채 새로 생기는 role=status는 낭독기가 놓치기 쉽다. 알림은 위의 늘 있는 낭독 문장이 맡는다. */}
          {bannerOn && <LoadErrorBanner role="status" title={banner.title} message={banner.message} onRetry={() => void retry()} retrying={retrying} />}

          {empty ? (
            <section>
              {/* 서버 추가는 관리자만 한다(읽기 전용 계정의 /servers/new는 목록으로 돌아간다). 문구는 서버 목록의 빈 상태와 같다. */}
              <EmptyState icon={Radar} headingLevel="h2" title="아직 서버가 없습니다"
                description={isAdmin ? '서버를 추가하면 업타임 모니터와 데이터를 연결할 수 있습니다.' : '관리자가 서버를 추가하면 여기에 상태가 보입니다.'}>
                <AdminOnly><ButtonLink to={NEW_SERVER_PATH}><Plus />서버 추가</ButtonLink></AdminOnly>
              </EmptyState>
            </section>
          ) : (
            <div className="flex flex-col gap-section">
              <SummaryStrip rows={servers.rows} monitors={monitors.map(({ monitor }) => monitor)}
                outageCount={outageCount} activeEpisodes={activeEpisodes} logSummary={logSummary} statusUnknown={statusUnknown}
                noServerList={noServerList} monitorsUnknown={monitorsUnknown} timelineFailed={timelineFailed} />

              <Section id="attention" className="scroll-mt-5" title="살펴볼 서버" meta={statusUnknown ? null : attention.length}>
                {/* 장애·확인 필요가 없으면 그것을 말한다. 상태를 모르면 "없음"이라고 하지 않는다. */}
                {noServerList ? <Unknown text="서버 상태를 불러오지 못해 확인할 수 없음" />
                  : attention.length === 0 && (statusUnknown ? <Unknown text="불러온 영역에서는 장애·확인 필요 없음" /> : (
                    <div className="flex items-center gap-3">
                      <CircleCheck className="text-ok-text" />
                      <p className="type-body text-text-muted">장애·확인 필요 없음</p>
                    </div>
                  ))}
                {attention.length > 0 && <AttentionTable rows={attention} timeline={activeEpisodes} buckets={buckets} bucketFailures={bucketFailures} />}
              </Section>

              {/* 같은 호스트 제안(ADR 0012). 지금의 이상보다 덜 급한 정리 일이라 살펴볼 서버 다음이다. 합치기·다른 호스트 표시는 관리자 쓰기다. */}
              <AdminOnly><SameHostSuggestions rows={servers.rows} /></AdminOnly>

              <div className="grid grid-cols-1 gap-x-10 gap-y-section xl:grid-cols-2">
                <Section title="최근 장애"
                  meta={<><span aria-hidden="true">7일</span><span className="sr-only">{timelineFailed ? '7일, 확인 불가'
                    : `7일간 ${timeline.length >= TIMELINE_LIMIT ? '최근 ' : ''}${timeline.length}건`}</span></>}>
                  <div className="space-y-heading">
                    {/* 다시 시도는 페이지 위 배너 하나가 맡는다(같은 버튼이 둘이었다). 기록이 없으면 제목만으로 충분하다. */}
                    {timelineFailed && (
                      <LoadErrorBanner inline role="status" title="장애 이력을 불러오지 못했습니다"
                        message={timeline.length > 0 ? '이전에 불러온 기록입니다. 최신 기록은 확인할 수 없습니다.' : undefined} />
                    )}
                    {timeline.length === 0 ? (
                      !timelineFailed && <p className="type-body text-text-muted">최근 7일 장애 없음</p>
                    ) : (
                      // 시각은 둘째 줄 오른쪽에 고정한다. 줄 끝에 이어 붙였을 때는 좁은 화면의 말줄임이 시각부터 지웠다.
                      <List label="최근 장애" wide>
                        {/* 규칙 위반도 든다: 행은 그 장애 화면(확인하는 곳)으로 가고, 모양은 규칙 심각도다(경고는 `확인 필요` 세모, incidentTone). */}
                        {timeline.map((episode) => {
                          const tone = incidentTone(episode).tone;
                          const target = episode.rule ? episode.targetName : withParent(episode.targetName, episode.targetPath);
                          return (
                            <ListRow key={`${episode.source}-${episode.targetPath}-${episode.startedAt}`} to={episode.targetPath}
                              marker={episode.active ? <StatusShape tone={tone} /> : <ResolvedMark />}
                              title={<span className={episode.active ? undefined : "text-text-muted"}>{target}</span>}
                              trailing={episode.active
                                ? <span className={`type-label-sm ${STATUS_TEXT[tone]}`}>진행 중 · {formatDuration(episode.durationSec)}</span>
                                : `복구 · ${formatDuration(episode.durationSec)}`}
                              detail={[episode.rule, episodeTitle(episode)].filter(Boolean).join(" · ")} detailSize="caption"
                              trailingDetail={formatIncidentTime(episode.startedAt)} />
                          );
                        })}
                      </List>
                    )}
                  </div>
                </Section>

                <Section title="업타임 모니터" meta={monitorsUnknown ? null : `${monitors.length}개`}>
                  {monitorsUnknown && monitors.length === 0 ? <Unknown text="업타임 모니터를 불러오지 못해 확인할 수 없음" /> : monitors.length === 0 ? (
                    <p className="type-body text-text-muted">업타임 모니터 없음</p>
                  ) : (
                    <div>
                      {/* 띠(24시간)와 숫자(90일)의 기간은 머리 줄이 말한다(§4.8). 띠가 셋째 줄로 내려가는 휴대폰에는 두지 않는다. */}
                      <div aria-hidden="true" className="hidden pb-2 type-label-sm text-text-faint sm:block"><UptimePeriodHead label="90일" /></div>
                      <List label="업타임 모니터" wide>
                        {shownMonitors.map(({ monitor, row }) => (
                          <MonitorRow key={monitor.id} monitor={monitor} row={row} buckets={buckets[monitor.id]} bucketsFailed={bucketFailures.has(monitor.id)} />
                        ))}
                      </List>
                      {sortedMonitors.length > MONITOR_PREVIEW && (
                        <div className="list-more">
                          <ListMore expanded={showAllMonitors} onToggle={() => setShowAllMonitors((value) => !value)}
                            label={showAllMonitors ? '접기' : `모니터 ${sortedMonitors.length - MONITOR_PREVIEW}개 더 보기`} />
                        </div>
                      )}
                    </div>
                  )}
                </Section>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * 첫 조회 동안의 자리. 불러온 화면과 같은 모양이다: 요약 띠(칸 넷), 살펴볼 서버의 제목과 행, `xl`부터 두 열인 최근 장애·업타임 모니터.
 * 예전 뼈대는 요약 띠가 한 상자 높이 하나라 휴대폰에서 불러온 뒤 401px가 밀렸다.
 */
function OverviewSkeleton() {
  // 목록 행(ListRow) 모양: 표지 칸 + 제목 줄과 둘째 줄.
  const rows = (count: number) => (
    <div>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-start gap-3 py-2.5">
          <span className="flex h-5 min-w-5 items-center justify-center"><Skeleton className="size-2.5" /></span>
          <div className="flex min-w-0 flex-1 flex-col gap-intra"><Skeleton className="h-3.5 w-40 max-w-full" /><Skeleton className="h-3 w-24" /></div>
        </div>
      ))}
    </div>
  );
  return (
    <div aria-hidden="true" className="flex flex-col gap-section">
      <div className={STRIP}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${TILE} flex flex-col gap-intra`}>
            <Skeleton className="h-3 w-16" /><Skeleton className="h-6 w-14" /><Skeleton className="h-3 w-24 max-w-full" />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-heading">
        <Skeleton className="h-4 w-24" />
        <div className="border-b border-border">
          {[0, 1].map((i) => <div key={i} className="flex h-12 items-center border-t border-border"><Skeleton className="h-3.5 w-40 max-w-full" /></div>)}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-10 gap-y-section xl:grid-cols-2">
        {['w-20', 'w-24'].map((width) => <div key={width} className="flex flex-col gap-heading"><Skeleton className={`h-4 ${width}`} />{rows(3)}</div>)}
      </div>
    </div>
  );
}

/** 조회 실패로 판단할 수 없는 자리. 다시 시도는 페이지 위 배너가 맡는다. 색은 아이콘에만 싣는다(§5.3). */
function Unknown({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3">
      <RefreshCwOff className="text-attn-text" />
      <p className="type-body text-text-muted">{text}</p>
    </div>
  );
}

function SummaryStrip({ rows, monitors, outageCount, activeEpisodes, logSummary, statusUnknown, noServerList, monitorsUnknown, timelineFailed }: {
  rows: ServerRow[];
  monitors: UptimeMonitor[];
  outageCount: number;
  activeEpisodes: TimelineIncident[];
  logSummary: LogServiceSummary[] | null;
  /** 대상 목록 가운데 하나라도 불러오지 못했다. 정상·장애 수를 단정하지 않는다. */
  statusUnknown: boolean;
  noServerList: boolean;
  monitorsUnknown: boolean;
  timelineFailed: boolean;
}) {
  // 대표 업타임은 90일이다(DESIGN.md §4.7). 24시간 최저은 보조 줄에 둔다.
  const minimum = (values: (number | undefined)[]) => {
    const known = values.filter((value): value is number => value !== undefined);
    return known.length ? Math.min(...known) : undefined;
  };
  const lowestMonitor = monitors.reduce<UptimeMonitor | undefined>((lowest, monitor) =>
    monitor.uptime90d !== undefined && (lowest?.uptime90d === undefined || monitor.uptime90d < lowest.uptime90d) ? monitor : lowest, undefined);
  const minUptime = lowestMonitor?.uptime90d;
  const minUptime24h = minimum(monitors.map((monitor) => monitor.uptime));
  const longest = activeEpisodes.reduce((max, episode) => Math.max(max, episode.durationSec), 0);
  const errorTotal = logSummary?.reduce((sum, s) => sum + s.error, 0);
  const { counts: hourly, lastHour } = hourlyErrors(logSummary ?? []);

  // 확인된 장애는 일부 목록을 불러오지 못해도 센다. 모르는 것은 장애 0건이 아니라 `일부 확인 불가`다(§2.8).
  const outage = (
    <Tile key="outage" label="진행 중 장애"
      value={statusUnknown && outageCount === 0 ? '-' : <span className={outageCount > 0 ? 'text-crit-text' : undefined}>{outageCount}</span>}
      unit={statusUnknown && outageCount === 0 ? undefined : '건'}
      foot={outageFoot(statusUnknown, outageCount, longest, timelineFailed)}
    />
  );
  const tiles = [
    // 조회에 실패한 칸은 0이나 "없음"이 아니라 `-`와 `확인 불가`다. 일부만 실패하면 확인된 수만 보인다.
    <ServersTile key="servers" rows={rows} statusUnknown={statusUnknown} noServerList={noServerList} />,
    // 선 그래프를 두지 않는다: 축 표시 없이 하한을 99%로 잡아 0.1%p 차이가 급락으로 그려졌다. 시간별 결과는 아래 업타임 모니터의 띠가 보인다.
    <Tile key="uptime" label="최저 업타임 · 90일"
      value={monitorsUnknown || minUptime === undefined ? '-' : minUptime.toFixed(2)} unit={monitorsUnknown || minUptime === undefined ? undefined : '%'}
      foot={monitorsUnknown ? '확인 불가' : [lowestMonitor?.name, minUptime24h !== undefined ? `24시간 ${minUptime24h.toFixed(2)}%` : null].filter(Boolean).join(' · ')}
    />,
    outage,
    // 링크의 누르는 자리는 휴대폰에서 위아래로 44px까지 넓히되 칸의 줄 간격은 바꾸지 않는다(서버 머리말의 원인 링크와 같은 ::before).
    // 시간별 막대는 넓은 칸에만 둔다. 휴대폰의 반 칸에서는 막대가 값 아래 줄로 떨어져 옆 칸보다 한 줄 길었다. 시간별 수는 로그 화면이 보인다.
    // 라벨은 옆 칸들과 같은 글자이고(밑줄 없음) 꺾쇠가 이동을 말한다: 네 칸 가운데 이 라벨만 밑줄 링크라 다른 칸과 단계가 달라 보였다(2026-12-19).
    <Tile key="logs" label={<Link to={ALL_LOGS_PATH} className="relative inline-flex items-center gap-0.5 hover:text-text hover:underline hover:underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-3.5 before:content-[''] sm:before:-inset-y-1">오류 로그<ChevronRight aria-hidden="true" className="size-3.5" /></Link>}
      value={errorTotal ?? '-'} unit={errorTotal === undefined ? undefined : '건'}
      chart={hourly.some((n) => n > 0) && <span className="hidden sm:contents"><Bars values={hourly} lastHour={lastHour} /></span>}
      foot={errorTotal === undefined ? '확인 불가' : `24시간 · 최근 1시간 ${hourly[hourly.length - 1] ?? 0}건`}
    />,
  ];
  // 장애가 있으면 장애 칸이 첫 칸이다(휴대폰 2×2의 왼쪽 위). 바로 아래 `살펴볼 서버`가 원인 목록이다.
  // 정상이면 정상 서버 수가 먼저다(DESIGN.md §4.8 장애 우선 배치).
  const ordered = outageCount > 0 ? [outage, ...tiles.filter((tile) => tile !== outage)] : tiles;

  return <section aria-label="요약" className={STRIP}>{ordered}</section>;
}

/** 정상 서버 칸. 일부를 모르면 정상 수는 `-`이고 확인된 장애·확인 필요·대기 수만 남긴다. 서버 목록을 모르면 전부 확인 불가다. */
function ServersTile({ rows, statusUnknown, noServerList }: { rows: ServerRow[]; statusUnknown: boolean; noServerList: boolean }) {
  const count = (tone: StatusTone) => rows.filter((row) => row.state === tone).length;
  if (noServerList) return <Tile label="정상 서버" value="-" foot="확인 불가" />;
  return (
    <Tile label="정상 서버"
      // 분모는 단위와 같은 18/500이다(DESIGN.md §2.2 Stat 단위).
      value={<>{statusUnknown ? '-' : count('healthy')}<span className="type-stat text-text-faint"> / {rows.length}</span></>}
      foot={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {(['error', 'warn', 'idle'] as const).filter((tone) => !statusUnknown || count(tone) > 0).map((tone) => <ToneCount key={tone} tone={tone} n={count(tone)} />)}
        {/* `일부 확인 불가`는 두 칸(진행 중 장애·정상 서버) 모두 foot의 마지막 줄이다. 한 칸은 같은 줄 끝, 다른 칸은 다음 줄로 떨어져 자리가 달랐다(2026-12-19). */}
        {statusUnknown && <span className="basis-full whitespace-nowrap">일부 확인 불가</span>}
      </span>}
    />
  );
}

/** 진행 중 장애 칸의 아래 줄. 0건이면 값이 말하므로 비운다. 상태를 모르면 "없음"이라 하지 않고, 확인된 장애가 있으면 그 수 옆에 `일부 확인 불가`를 붙인다. */
function outageFoot(statusUnknown: boolean, outageCount: number, longest: number, timelineFailed: boolean): ReactNode {
  if (outageCount === 0) return statusUnknown ? '확인 불가' : undefined;
  const parts = [longest > 0 ? `최장 ${formatDuration(longest)} 경과` : timelineFailed ? '경과 시간 확인 불가' : '', statusUnknown ? '일부 확인 불가' : ''].filter(Boolean);
  // 각 말은 줄 중간에서 끊지 않는다(정상 서버 칸의 상태 수와 같은 배치). 반 칸에서 `일부 확인 / 불가`로 갈렸다.
  return parts.length > 0 ? <span className="flex flex-wrap gap-x-3 gap-y-1">{parts.map((part) => <span key={part} className={`whitespace-nowrap ${part === '일부 확인 불가' ? 'basis-full' : ''}`}>{part}</span>)}</span> : undefined;
}

/** 요약 띠의 칸. 글자는 공용 Stat이다(라벨 → 값 4px, 보조 줄은 고정폭 숫자). */
function Tile({ value, foot, ...stat }: Omit<Parameters<typeof Stat>[0], 'detail'> & { foot: Parameters<typeof Stat>[0]['detail'] }) {
  // 값과 단위(`99.80%`, `6 / 13`)는 한 덩어리다. Stat의 값 줄은 값과 옆 조작 사이를 띄우므로 하나로 감싼다.
  return <div data-layout-card className={TILE}><Stat {...stat} value={<span className="tabular-nums">{value}</span>} detail={foot} /></div>;
}

/** 상태별 서버 수. 0이면 같은 모양을 흐린 색으로 그린다(FilterChips와 같은 규칙, §5.4): 0건인 장애를 빨간 모양으로 보이지 않고, 빈 자리만 남기지도 않는다. */
function ToneCount({ tone, n }: { tone: StatusTone; n: number }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${n > 0 ? STATUS_TEXT[tone] : 'text-text-faint'}`}>
      <StatusShape tone={tone} muted={n === 0} size={8} />{STATE_LABEL[tone]} {n}대
    </span>
  );
}

const HOUR = 3_600_000;

/** 24시간 시간별 오류 로그 수(오래된 것부터 24칸)와 마지막 칸의 시(0~23). 서버는 빈 시간을 주지 않는다. */
function hourlyErrors(summaries: LogServiceSummary[]): { counts: number[]; lastHour: number } {
  const now = Math.floor(Date.now() / HOUR) * HOUR;
  const counts = Array.from({ length: 24 }, () => 0);
  for (const summary of summaries) for (const bucket of summary.buckets) {
    const slot = 23 - Math.round((now - Math.floor(Date.parse(bucket.time) / HOUR) * HOUR) / HOUR);
    if (slot >= 0 && slot < 24) counts[slot] += bucket.error;
  }
  return { counts, lastHour: new Date(now).getHours() };
}

/**
 * 시간별 오류 로그 수. 로그 화면의 error 막대와 같은 표지(LEVEL_MARK.error, 채움)다(DESIGN §1.5).
 * 칸은 4px 간격에 3px 막대라 픽셀 경계에 맞는다(90px를 24로 나누면 3.75px 막대가 흐리게 번졌다).
 * 그림만으로는 읽히지 않으므로 가장 많았던 시간을 이름으로 말한다.
 */
function Bars({ values, lastHour }: { values: number[]; lastHour: number }) {
  const max = Math.max(...values, 1);
  const peak = values.indexOf(Math.max(...values));
  const peakHour = (lastHour - (values.length - 1 - peak) + 24) % 24;
  return (
    <svg width="96" height="24" viewBox="0 0 96 24" role="img" aria-label={`시간별 오류 로그, 가장 많은 때는 ${peakHour}시 ${values[peak]}건`} className="shrink-0">
      {values.map((v, i) => {
        const h = v > 0 ? Math.max(2, Math.round((v / max) * 24)) : 0;
        return <g key={i}>{levelRect({ mark: LEVEL_MARK.error, x: i * 4, y: 24 - h, width: 3, height: h })}</g>;
      })}
    </svg>
  );
}

/** 살펴볼 서버 표의 열(목록 컨테이너 기준, §4.8). 좁으면 이름 · 원인(둘째 줄) · 띠와 업타임(셋째 줄) · 상태 두 칸이다. */
// 끝 열은 업타임 띠 144px + 12px + 숫자 56px다. 아래 업타임 모니터 목록의 띠와 폭·시작점이 같다(2026-12-19, 전에는 180px이라 36px 어긋났다).
const COLS = 'grid-cols-[minmax(0,1fr)_auto] @4xl:grid-cols-[minmax(0,12rem)_6rem_minmax(0,1fr)_4.5rem_13.25rem]';
/** 행의 모양은 ResourceTable과 같다: 위 헤어라인, 글자와 선은 본문 정렬선 안, hover 채움만 16px 바깥(fill-bleed), 칸은 위에 맞춘다. */
const ROW = 'fill-bleed grid gap-4 border-t border-border py-3 text-text transition-colors hover:bg-surface-hover active:bg-surface-active';

function AttentionTable({ rows, timeline, buckets, bucketFailures }: {
  rows: ServerRow[];
  timeline: TimelineIncident[];
  buckets: Buckets;
  bucketFailures: ReadonlySet<string>;
}) {
  return (
    // 열은 뷰포트가 아니라 이 표의 폭으로 가른다(§3.8). 뷰포트 md였을 때 768px에서 원인 열이 9px까지 줄었다.
    // 펼치지 않는다: 표와 행 구분선은 본문 폭 안이다(table-bleed와 같은 정렬선, §4.5). 이 머리 줄은 위 패딩이 없어 위로 당기지도 않는다.
    <div className="@container">
      <div aria-hidden="true" className={`hidden gap-4 pb-2 type-label-sm text-text-faint @4xl:grid ${COLS}`}>
        {/* 첫 머리는 상태 모양(20px) + 12px 뒤의 이름에 맞춘다. 숫자 열은 오른쪽 정렬이다. */}
        <span className="ps-8">서버</span><span>상태</span><span>원인</span><span className="text-right">경과</span>
        {/* 숫자와 띠 모두 가장 나쁜 모니터 기준이다(서버 상태와 같은 최악 기준). 띠와 숫자는 기간이 달라 머리가 각각의 기간을 말한다(§4.8). */}
        <UptimePeriodHead label="최저 · 90일" />
      </div>
      <ul className="border-b border-border">
        {rows.map((row) => {
          // 원인은 이상 항목을 `, `로 잇고 사용률은 기준을 괄호에 둔다(`메모리 72.8%(기준 70%)`, §5.4). ` · `는 담당 앞에 하나만 쓴다.
          // 표는 경과 열이 지속 시간을 말하므로 원인에 `(6분째)`를 붙이지 않는다. 경과 열이 없는 좁은 화면의 둘째 줄만 붙인다(항목을 잇는 쉼표와 헷갈리지 않게 괄호다).
          const causeOf = (withElapsed: boolean) => row.issues.length > 0
            ? row.issues.map((issue) => `${issue.name === row.server.name ? '' : `${issue.name} `}${withThreshold(issue.detail, issue.threshold)}${withElapsed && issue.elapsed ? `(${issue.elapsed}째)` : ''}`).join(', ')
            : row.cause?.text ?? '';
          const episodes = timeline.filter((episode) => episode.targetPath.startsWith(serverPrefix(row.server.id)));
          const longest = episodes.reduce((max, episode) => Math.max(max, episode.durationSec), 0);
          // 진행 중 업타임 장애를 누가 맡았는지 흐린 글자로만 보인다. 확인 버튼은 상세에만 둔다(목록에서 실수로 누르지 않게).
          // 맡지 않은 장애는 `확인 안 됨`이 아니라 `맡은 사람 없음`이다: 바로 옆 상태 열의 `확인 필요`와 같은 상태로 읽혔다(DESIGN.md §4.13).
          const outages = episodes.filter((episode) => episode.id !== undefined);
          const ackNote = outages.length === 0 ? '' : outages.every((episode) => episode.ack) ? `${outages[0].ack?.by} 확인` : '맡은 사람 없음';
          const ack = ackNote && <span className="text-text-faint"> · {ackNote}</span>;
          const series = row.targets.monitors.map((monitor) => buckets[monitor.id]).filter(Boolean);
          const seriesFailed = row.targets.monitors.some((monitor) => bucketFailures.has(monitor.id));
          const hasUptime = seriesFailed || series.length > 0 || row.uptime !== undefined;
          const uptime = <>
            {seriesFailed ? <BucketsFailed /> : series.length > 0 && <UptimeStrip buckets={worstBuckets(series)} className="w-24 @4xl:w-36" />}
            {row.uptime !== undefined && <span className="tabular-nums type-caption text-text-muted @4xl:min-w-14 @4xl:text-right"><span className="sr-only">가장 낮은 모니터 업타임 </span>{row.uptime.toFixed(2)}%</span>}
          </>;
          return (
            <li key={row.server.id}>
              <Link to={serverPath(row.server.id)} className={`${ROW} ${COLS}`}>
                <span className="flex min-w-0 items-start gap-lead">
                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center"><StatusShape tone={row.state} /></span>
                  <span className="min-w-0">
                    {/* 이름과 원인은 자르지 않고 줄을 바꾼다(행 전체가 링크라 잘린 글자를 따로 열 자리가 없다). */}
                    <span className="block wrap-anywhere type-label">{row.server.name}</span>
                    {/* 둘째 줄은 이름 아래 4px, 12/18이다(§3.7 항목 안 간격). */}
                    <span className="mt-intra block wrap-anywhere type-caption-stack text-text-muted @4xl:hidden">{causeOf(true)}{ack}</span>
                    {/* 좁은 화면에서도 업타임은 띠와 함께 보인다(§0). 열 대신 셋째 줄이다. */}
                    {hasUptime && <span className="mt-intra flex items-center gap-lead @4xl:hidden">{uptime}</span>}
                  </span>
                </span>
                <span className={`type-label ${STATUS_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
                <span className="hidden wrap-anywhere type-body text-text-muted @4xl:block">{causeOf(false)}{ack}</span>
                <span className="hidden text-right tabular-nums type-body text-text-muted @4xl:block">
                  {longest > 0 ? <><span className="sr-only">경과 </span>{formatDuration(longest)}</> : <NoValue reason="진행 중 장애 없음" focusable={false} />}
                </span>
                <span className="hidden items-center justify-end gap-lead @4xl:flex">
                  {hasUptime ? uptime : row.targets.monitors.length > 0 && <span className="type-body text-text-muted"><NoValue reason="업타임 기록 없음" focusable={false} /></span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 업타임 기록(띠) 조회가 실패한 자리. 띠가 조용히 사라지면 기록이 없는 모니터와 구분되지 않는다. 색은 아이콘에만 싣는다(§5.3). */
function BucketsFailed() {
  return <span className="inline-flex items-center gap-1 whitespace-nowrap type-caption text-text-muted"><RefreshCwOff className="text-attn-text" />기록 확인 불가</span>;
}

/**
 * 업타임 모니터 한 줄(공용 ListRow): 첫 줄은 이름과 띠·업타임, 둘째 줄은 서버와 응답 시간이다.
 * 휴대폰은 띠를 서버 이름 아래 셋째 줄에 둔다: 둘째 줄 오른쪽에 두면 320px에서 서버 이름이 65px만 남았다. 띠를 숨기지는 않는다.
 */
function MonitorRow({ monitor, row, buckets, bucketsFailed }: {
  monitor: UptimeMonitor; row: ServerRow; buckets?: ServiceHistoryPoint[]; bucketsFailed: boolean;
}) {
  const state = uptimeState(monitor);
  const [tone, label] = UPTIME_STATE_LIGHT[state];
  const strip = (width: string) => (bucketsFailed ? <BucketsFailed /> : buckets && <UptimeStrip buckets={buckets} className={width} />);
  const hasStrip = bucketsFailed || Boolean(buckets);
  return (
    <ListRow to={monitorPath(row.server.id, monitor.id)} marker={<StatusShape tone={tone} mark={UPTIME_STATE_MARK[state]} label={label} />}
      title={monitor.name}
      // 숫자는 이름과 같은 기준선에 서고, 띠만 줄의 가운데에 선다.
      trailing={<span className="flex items-baseline gap-3">
        {hasStrip && <span className="hidden self-center sm:flex">{strip('w-36')}</span>}
        <span className="min-w-14 text-right">{uptimeText(monitor)}</span>
      </span>}
      detail={<>{row.server.name}{hasStrip && <span className="mt-intra flex sm:hidden">{strip('w-24')}</span>}</>} detailSize="caption"
      // 상태는 앞의 모양이 말한다. 정상 응답이 없으면(실패·일시정지·대기) `-`다.
      trailingDetail={<span className="inline-block min-w-14 text-right">{state === 'up' && monitor.responseTime !== undefined
        ? withUnit(String(Math.round(monitor.responseTime)), 'ms')
        : <NoValue reason="응답 시간 없음" focusable={false} />}</span>} />
  );
}
