import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { SCRIM_PANEL_DIALOG, backdropDismiss } from '../../hooks/useOverlay';
import { useModalDialog } from '../../hooks/useModalDialog';
import { api, type AgentServiceFlat, type ConnectedAgent, type DatabaseStatus, type ObservedService, type Server, type UptimeMonitor } from '../../services/api';
import { ContainerName } from '../common/ContainerName';
import { StatusShape } from '../common/StatusShape';
import { SELECTED_CELL } from '../common/selectedCell';
import { NAV_SECTIONS } from './navSections';
import { ALL_LOGS_PATH, appPath, databasePath, monitorPath, serverPath } from '../../features/servers/serverPaths';
import { containerPath } from '../../features/docker/dockerPaths';
import { Activity, AppWindow, Database, ScrollText, Search, ServerIcon, type LucideIcon } from 'lucide-react';

// Fired by the sidebar search button; ⌘K/Ctrl+K toggles directly.
export const OPEN_PALETTE_EVENT = 'everyup:command-palette';

/** 셸의 키 표시(사이드바 검색 버튼의 Ctrl K, 팔레트의 Esc)는 이 모양 하나다. */
export const KBD = 'shrink-0 whitespace-nowrap rounded-md surface-raised px-1.5 font-sans type-label-sm text-text-faint';

interface PaletteItem {
  id: string;
  icon?: LucideIcon;
  label: string;
  /** 컨테이너: 이름의 프로젝트를 흐리게 그린다. */
  container?: boolean;
  meta?: string;
  to: string;
  healthy?: boolean; // service items show a status dot instead of an icon
}

const optionId = (item: PaletteItem) => `command-palette-option-${item.id}`;

export function CommandPalette() {
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [agents, setAgents] = useState<ConnectedAgent[]>([]);
  const [services, setServices] = useState<AgentServiceFlat[]>([]);
  const [servers, setServers] = useState<Server[]>([]);
  const [monitors, setMonitors] = useState<UptimeMonitor[]>([]);
  const [apps, setApps] = useState<ObservedService[]>([]);
  const [databases, setDatabases] = useState<DatabaseStatus[]>([]);
  const [dataStatus, setDataStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  // 다시 시도: 바뀌면 아래 effect가 목록을 다시 받는다.
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const closePalette = useCallback(() => setOpen(false), []);

  // 네이티브 모달 <dialog>다: 뒤 화면은 inert가 되고, Tab은 창 안에 갇히며, 닫으면 연 버튼으로 포커스가 돌아간다(ConfirmDialog와 같다).
  useModalDialog(open, dialogRef, inputRef);

  const showPalette = () => {
    setQuery('');
    setIndex(0);
    setOpen(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) {
          closePalette();
        } else {
          showPalette();
        }
      }
    };
    const onOpen = () => showPalette();
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
    };
  }, [closePalette, open]);

  // Fresh data on every open; palette renders fine with none (pages only).
  useEffect(() => {
    if (!open) return;
    const loadTimer = window.setTimeout(() => {
      setDataStatus('loading');
      // 하나가 실패해도 불러온 대상은 검색할 수 있게 한다.
      // Docker 호스트도 서버다(ADR 0012): 서버 목록은 Docker 서버를 함께 받는다. Docker Collector 목록은 컨테이너의 서버를 찾는 데 쓴다.
      const lists = [api.getAgents(), api.getAllAgentServicesFlat(), api.getServers({ includeDocker: true }), api.getUptimeMonitors(), api.getObservedServices(), api.getDatabases()] as const;
      void Promise.allSettled(lists)
        .then((results) => {
          const [agts, svcs, srvs, mons, obs, dbs] = results;
          if (agts.status === 'fulfilled') setAgents(agts.value ?? []);
          if (svcs.status === 'fulfilled') setServices(svcs.value ?? []);
          if (srvs.status === 'fulfilled') setServers(srvs.value ?? []);
          if (mons.status === 'fulfilled') setMonitors(mons.value ?? []);
          if (obs.status === 'fulfilled') setApps(obs.value ?? []);
          if (dbs.status === 'fulfilled') setDatabases(dbs.value ?? []);
          setDataStatus(results.every((result) => result.status === 'fulfilled') ? 'idle' : 'error');
        });
    }, 0);
    return () => window.clearTimeout(loadTimer);
  }, [open, attempt]);

  const items: PaletteItem[] = useMemo(() => {
    const serverNames = new Map(servers.map((server) => [server.id, server.name]));
    // 모니터와 앱은 서버의 대상이다. 서버 이름을 몰라도(서버 목록 조회 실패) 대상은 찾을 수 있다.
    const ownerOf = (serverId: string, noun: string) => (serverNames.has(serverId) ? `${serverNames.get(serverId)}의 ${noun}` : noun);
    // 컨테이너의 서버는 그것을 발견한 Docker Collector의 서버다. Collector 목록을 모르면 Collector ID가 곧 서버 ID다(migrateV59).
    const serverOfCollector = (agentId: string) => agents.find((agent) => agent.id === agentId)?.serverId || agentId;
    return [
    // 메뉴는 이름만 둔다. 개요에 붙던 `홈`은 같은 곳의 세 번째 이름이었다.
    ...NAV_SECTIONS.map((section) => ({ id: `page-${section.to.slice(1) || 'home'}`, icon: section.icon, label: section.label, to: section.to })),
    // 사이드바에 없는 서버 섹션의 화면(설계 6.6). `서버` 표시는 서버 하나처럼 읽혀 붙이지 않는다.
    { id: 'page-logs', icon: ScrollText, label: '전체 로그', to: ALL_LOGS_PATH },
    ...servers.map((server) => ({
      id: `server-${server.id}`, icon: ServerIcon, label: server.name, meta: '서버', to: serverPath(server.id),
    })),
    ...monitors.flatMap((monitor) => monitor.serverId ? [{
      id: `monitor-${monitor.id}`, icon: Activity, label: monitor.name, meta: ownerOf(monitor.serverId, '모니터'),
      to: monitorPath(monitor.serverId, monitor.id),
    }] : []),
    ...apps.flatMap((app) => app.serverId ? [{
      id: `app-${app.id}`, icon: AppWindow, label: app.name, meta: ownerOf(app.serverId, '앱'), to: appPath(app.serverId, app.id),
    }] : []),
    ...databases.map((db) => ({
      id: `db-${db.id}`, icon: Database, label: db.name, meta: ownerOf(db.serverId, 'DB'), to: databasePath(db.serverId, db.id),
    })),
    ...services.map((s) => {
      // 컨테이너도 서버의 대상이다(모니터, 앱과 같은 `<서버>의 …`).
      const serverId = serverOfCollector(s.agentId);
      return { id: `svc-${s.agentId}-${s.key}`, label: s.name, container: true, meta: ownerOf(serverId, '컨테이너'), to: containerPath(serverId, s.key), healthy: s.healthy };
    }),
    ];
  }, [agents, apps, databases, monitors, servers, services]);

  const filtered = useMemo(() => {
    if (!query) return items;
    const q = query.toLowerCase();
    return items.filter((i) => i.label.toLowerCase().includes(q) || i.meta?.toLowerCase().includes(q));
  }, [items, query]);

  const go = (item: PaletteItem) => {
    closePalette();
    navigate(item.to);
  };

  const retry = () => {
    setAttempt((n) => n + 1);
    // 누른 버튼은 불러오는 동안 사라진다. 포커스는 검색 칸으로 돌린다.
    inputRef.current?.focus();
  };

  const onInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[index]) go(filtered[index]);
    }
  };

  // Keep the active row visible while arrowing through a long list.
  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!open) return null;

  const active = filtered[index];
  // 비어 있을 때 결과가 정말 없는지, 아직 못 받은 대상 때문인지 함께 말한다.
  const emptyText = `'${query}'에 맞는 항목이 없습니다.${
    dataStatus === 'error' ? ' 일부 항목을 불러오지 못해 결과가 빠졌을 수 있습니다.' : dataStatus === 'loading' ? ' 항목을 아직 불러오는 중입니다.' : ''
  }`;

  return (
    // 네이티브 <dialog>라 Escape는 cancel로 온다. 밑에 깔린 패널(useOverlay)이 window의 keydown으로 같은 Escape를 받지 않게 여기서 멈춘다.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-label="검색"
      onCancel={(e) => { e.preventDefault(); closePalette(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}
      {...backdropDismiss(closePalette)}
      // 위에서 18vh(가운데보다 위, 결과가 아래로 늘어날 자리). 공용 창의 위 여백 변수만 바꿔 최대 높이도 함께 맞는다. 좌우 16px 여백. 배경은 패널과 같은 옅은 scrim이다.
      className={`mx-auto [--dialog-top:18vh]! w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-card surface-float p-0 text-text ${SCRIM_PANEL_DIALOG}`}
    >
      {/* Search input. 포커스는 늘 이 칸에 있어 윤곽선을 두지 않는다(캐럿과 바닥 헤어라인).
          윤곽이 있는 것은 고른 결과 줄 하나다: 둘 다 그리면 어느 쪽이 지금 선택인지 다퉜다(2026-12-18 데스크톱 점검). */}
      <div className="flex items-center gap-2 border-b border-border px-4">
        <Search className="text-text-faint" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={onInputKeyDown}
          role="combobox"
          aria-label="검색"
          aria-expanded={filtered.length > 0}
          aria-autocomplete="list"
          aria-controls={filtered.length > 0 ? 'command-palette-results' : undefined}
          aria-activedescendant={active ? optionId(active) : undefined}
          placeholder="서버, 앱, DB, 모니터, 메뉴 검색…"
          className="min-w-0 flex-1 bg-transparent py-3.5 type-control max-sm:text-base text-text outline-none placeholder:text-text-faint"
        />
        {/* 결과 수를 화면에도 보인다. 낭독은 바닥 줄의 상태가 맡는다. 휴대폰에서는 결과가 7줄쯤만 보여 나머지가 있는지 알 수 없었다. */}
        {query && filtered.length > 0 && <span aria-hidden="true" className="shrink-0 whitespace-nowrap type-caption tabular-nums text-text-faint">{filtered.length}개</span>}
        <kbd aria-hidden="true" className={KBD}>Esc</kbd>
      </div>

      {/* Results. 결과는 Tab 지점이 아니다: 포커스는 검색 칸에 있고 ↑↓가 aria-activedescendant로 고른다.
          높이는 줄 경계에서 끝나지 않게 잡아(휴대폰 44px 줄 6.8개, 넓은 화면 36px 줄 8.7개) 아래 줄이 조금 보이고, 넘치면 끝 표식(scroll-fade-y)을 둔다. */}
      {filtered.length === 0 ? (
        <p className="px-4 py-8 text-center type-body text-pretty text-text-muted">{emptyText}</p>
      ) : (
        <div
          id="command-palette-results"
          ref={listRef}
          role="listbox"
          aria-label="검색 결과"
          data-scroll-y
          className="scroll-fade-y max-h-[min(19rem,calc(82dvh-7rem))] overflow-y-auto overscroll-contain p-2 sm:max-h-[min(20rem,calc(82dvh-7rem))]"
        >
          {filtered.map((item, i) => (
            <div
              key={item.id}
              id={optionId(item)}
              role="option"
              tabIndex={-1}
              aria-selected={i === index}
              onClick={() => go(item)}
              onMouseMove={() => setIndex(i)}
              // 고른 줄은 다른 선택과 같은 한 단 올라온 면(SELECTED_CELL)이다. 선택은 강조색이 아니고, 3:1 선과 강제 색상 Highlight가 어느 줄인지 말한다.
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-text sm:min-h-0 ${
                i === index ? SELECTED_CELL : ''
              }`}
            >
              {item.icon ? (
                <item.icon className="text-text-faint" />
              ) : (
                <span className="inline-flex w-4 shrink-0 justify-center">
                  <StatusShape tone={item.healthy ? 'healthy' : 'error'} label={item.healthy ? '정상' : '장애'} size={8} />
                </span>
              )}
              {/* 이름이 주인공이라 자르지 않고 줄을 바꾼다. 서버 이름이 붙는 보조 표시도 같다(반을 넘지 않는다). */}
              <span className="min-w-0 flex-1 type-control wrap-anywhere">{item.container ? <ContainerName name={item.label} wrap /> : item.label}</span>
              {item.meta && (
                <span className="min-w-0 max-w-1/2 text-end type-caption text-text-faint wrap-anywhere">{item.meta}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Footer: 키 안내는 키보드가 있는 넓은 화면에서만. 상태 줄은 늘 있어 불러오기·실패가 바뀔 때 낭독된다.
          휴대폰에서 보일 상태가 없으면 빈 줄을 그리지 않고 낭독기에만 남긴다. 결과가 없으면 고를 것이 없어 키 안내도 두지 않는다. */}
      <div className={`flex items-center gap-3 border-t border-border px-4 py-2 type-caption text-text-faint ${dataStatus !== 'idle' ? '' : filtered.length === 0 ? 'sr-only' : 'max-sm:sr-only'}`}>
        {filtered.length > 0 && <>
          <span className="whitespace-nowrap max-sm:hidden">↑↓ 이동</span>
          <span className="whitespace-nowrap max-sm:hidden">Enter 열기</span>
        </>}
        <span role="status" className="ml-auto flex min-w-0 items-center gap-2">
          {dataStatus === 'loading' && '항목을 불러오는 중'}
          {dataStatus === 'error' && <span className="text-crit-text">일부 항목을 불러오지 못했습니다</span>}
          {dataStatus === 'idle' && query && <span className="sr-only">결과 {filtered.length}개</span>}
        </span>
        {dataStatus === 'error' && (
          <button type="button" onClick={retry} className="shrink-0 whitespace-nowrap link-underline text-text">다시 시도</button>
        )}
      </div>
    </dialog>
  );
}
