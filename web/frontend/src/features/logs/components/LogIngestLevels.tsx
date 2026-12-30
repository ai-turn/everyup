import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-hot-toast';
import { Button, Truncate } from '../../../components/common';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { api, type LogLevel } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { SlidersHorizontal } from 'lucide-react';

type Source = { observedServiceId: string } | { agentId: string; serviceKey: string };

const LEVELS: LogLevel[] = ['error', 'warn', 'info', 'debug', 'trace'];

/**
 * 어떤 레벨을 저장할지 정하는 서비스 설정. 로그 목록의 보기 필터 옆에 있으면 같은 레벨 선택이
 * 두 번 보여 헷갈렸다 — 상세 헤더 메타의 한 칸으로 둔다. [] = 전체 저장.
 */
export function LogIngestLevels(source: Source) {
  const directId = 'observedServiceId' in source ? source.observedServiceId : undefined;
  const agentId = 'agentId' in source ? source.agentId : undefined;
  const serviceKey = 'serviceKey' in source ? source.serviceKey : undefined;
  // null = 아직 모름. 실패를 []로 두면 "전체"로 잘못 읽힌다.
  const [saved, setSaved] = useState<LogLevel[] | null>(null);
  // null = 보기 상태
  const [draft, setDraft] = useState<LogLevel[] | null>(null);
  const [saving, setSaving] = useState(false);
  // 조회 실패를 '-'로만 두면 왜 변경할 수 없는지 알 수 없었다 — 실패를 따로 보여 주고 재시도한다.
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setLoadFailed(false);
    const request = directId ? api.getObservedServiceLogFilter(directId) : api.getAgentServiceLogFilter(agentId!, serviceKey!);
    request.then(r => setSaved((r?.levels ?? []) as LogLevel[])).catch(() => setLoadFailed(true));
  }, [directId, agentId, serviceKey, attempt]);

  // 저장할 것이 없으면 저장을 끈다. 편집을 열자마자 켜져 있으면 바꾸지 않은 값도 저장할 수 있었다.
  const savedSet = new Set(saved);
  const changed = draft !== null && (draft.length !== savedSet.size || draft.some(l => !savedSet.has(l)));
  // 이 칸은 머리말에 있어 같은 화면의 탭이나 기간을 바꿔도 남는다. 다른 화면으로 갈 때만 묻는다.
  const leave = useLeaveGuard(changed && !saving, ({ currentLocation, nextLocation }) => currentLocation.pathname === nextLocation.pathname);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const r = directId
        ? await api.setObservedServiceLogFilter(directId, draft)
        : await api.setAgentServiceLogFilter(agentId!, serviceKey!, draft);
      setSaved((r?.levels ?? []) as LogLevel[]);
      setDraft(null);
      toast.success('로그 수집 레벨을 저장했습니다');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  if (draft === null && saved === null && loadFailed) {
    return (
      // 칸 자리의 조회 실패는 `확인 불가`다(DESIGN §2.7). 문장을 경고색으로 칠하지 않는다(§5.3).
      <div role="status" className="flex min-w-0 flex-wrap items-center gap-x-3">
        <span className="type-body text-text">확인 불가</span>
        <Button variant="ghost" size="sm" onClick={() => setAttempt(n => n + 1)}>다시 시도</Button>
      </div>
    );
  }

  if (draft === null) {
    const shown = LEVELS.filter(l => saved?.includes(l)).join(', ');
    return (
      // 버튼은 값 바로 뒤 12px이다. 칸 끝(`ml-auto`)에 두면 넓은 화면에서 값과 128px 넘게 떨어져 무엇을 바꾸는지 읽히지 않았다.
      // 레벨 목록이 길면 버튼을 밀어내기 전에 목록이 잘린다.
      <div className="flex min-w-0 items-center gap-3">
        {/* 잘렸을 때만 힌트와 Tab 지점이 생긴다(Truncate). 다 보이는 레벨에 같은 글자의 힌트를 두지 않는다. */}
        <Truncate text={saved === null ? '불러오는 중…' : saved.length === 0 ? '전체' : shown}
          className={`${saved === null ? 'text-text-faint' : saved.length > 0 ? 'font-mono' : ''}`} />
        <Button collapseLabel variant="ghost" className="shrink-0" disabled={saved === null} onClick={() => setDraft(saved ?? [])}>
          <SlidersHorizontal />변경
        </Button>
      </div>
    );
  }

  return (
    // data-editing: DetailMeta가 이 행을 전체 폭으로 펴고 라벨을 위에 둔다.
    <div data-editing className="flex flex-col gap-label">
      {/* 여러 개를 고르는 칸은 체크박스다(DESIGN.md §4.1 다중 선택). 강조색 채움은 저장 한 곳에만 쓴다: 고른 레벨까지
          채우면 저장과 같은 모양이라 무엇이 주 버튼인지 읽히지 않았다(디자인 점검 K). 고른 칸은 체크와 3:1 중립 선이 말한다(선택은 강조색이 아니다, §1.4). */}
      <fieldset className="flex flex-wrap gap-1.5">
        <legend className="sr-only">로그 수집 레벨</legend>
        {LEVELS.map(l => (
          <label key={l} className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-control border border-border px-3 font-mono text-xs text-text-muted transition-colors hover:border-border-strong hover:text-text has-checked:border-control has-checked:bg-raised has-checked:text-text max-sm:h-11">
            <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-accent" checked={draft.includes(l)}
              onChange={(event) => setDraft(event.target.checked ? [...draft, l] : draft.filter(x => x !== l))} />
            {l}
          </label>
        ))}
      </fieldset>
      <p className="max-w-2xl type-body text-text-muted">선택한 레벨만 저장합니다. 모두 해제하면 앞으로 들어오는 로그를 모두 저장합니다.</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void save()} loading={saving} disabled={!changed}>저장</Button>
        <Button size="sm" variant="quiet" onClick={() => setDraft(null)}>취소</Button>
      </div>
      {/* 접힌 `연결 정보`(hidden) 안에서는 창이 그려지지 않아 이동만 막힌다. */}
      {createPortal(leave.dialog, document.body)}
    </div>
  );
}
