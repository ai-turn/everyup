import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Check } from 'lucide-react';
import { Button, Tooltip } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api, type Acknowledgement } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatFullDateTime } from '../../utils/incidentFormat';
import { ackDetail, ackLabel, ackNote } from './ackText';

/** 해제는 확인한 본인과 관리자만(서버가 막는다). 데모에는 로그인이 없어 관리자로 본다. */
function useCanWithdraw(ack?: Acknowledgement): boolean {
  const { user, isAdmin } = useAuth();
  return Boolean(ack) && (isAdmin || (ack?.byUserId !== undefined && ack.byUserId === user?.user_id));
}

/**
 * 담당자와 확인·해제. `확인 처리`는 제목 오른쪽(actionHost)에, 나머지는 놓인 자리에 그리고, 누른 뒤 포커스를 이어 준다.
 * `cell`은 `담당자` 라벨이 있는 장애 카드의 칸이다: 이름 아래에 시각과 확인한 곳을 두고, 없으면 `없음`이다.
 */
export function AckControl({ incidentId, ack, actionHost, actionSize, cell = false, onChange }: {
  incidentId: number | string;
  ack?: Acknowledgement;
  actionHost: HTMLElement | null;
  /** 머리말의 32px 조작 옆이면 sm. 포털은 놓인 자리의 ControlDefaultsContext를 받지 못한다. */
  actionSize?: 'sm' | 'md';
  cell?: boolean;
  onChange: (ack?: Acknowledgement) => void;
}) {
  const [busy, setBusy] = useState(false);
  const canWithdraw = useCanWithdraw(ack);
  // 누른 버튼은 결과와 함께 사라진다(확인 → 해제, 해제 → 확인). 포커스를 바뀐 자리의 버튼(없으면 그 자리)으로 옮긴다.
  const root = useRef<HTMLSpanElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current || (!ack && !actionHost)) return;
    moveFocus.current = false;
    const target = confirm.current ?? root.current?.querySelector<HTMLElement>('button') ?? root.current;
    if (target && !target.matches('button')) target.tabIndex = -1;
    target?.focus();
  }, [ack, actionHost]);
  const run = async (action: () => Promise<{ ack?: Acknowledgement }>) => {
    const focused = document.activeElement === confirm.current || root.current?.contains(document.activeElement);
    setBusy(true);
    try {
      const next = (await action()).ack;
      moveFocus.current = Boolean(focused);
      onChange(next);
    } catch (error) {
      toast.error(`${ack ? '확인 처리를 취소하지' : '장애를 확인 처리하지'} 못했습니다. ${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  };
  const acknowledge = () => run(() => api.ackIncident(String(incidentId)));
  const withdraw = () => run(() => api.unackIncident(String(incidentId)));

  if (!ack) {
    return (
      <span ref={root} className={cell ? '' : 'text-text-faint'}>
        {cell ? '없음' : ackNote()}
        {actionHost && createPortal(
          <Button ref={confirm} size={actionSize} loading={busy} onClick={() => void acknowledge()}><Check />확인 처리</Button>,
          actionHost,
        )}
      </span>
    );
  }
  if (cell) {
    return (
      <span ref={root} className="block">
        {ack.by}
        <Tooltip content={formatFullDateTime(ack.at)} focusable><span className="mt-intra block type-caption-stack tabular-nums text-text-muted">{ackDetail(ack)}</span></Tooltip>
        {canWithdraw && <Button size="sm" variant="quiet" className="-ms-3" loading={busy} onClick={() => void withdraw()}>확인 처리 취소</Button>}
      </span>
    );
  }
  return (
    <span ref={root} className="inline-flex items-center gap-1.5">
      <Check className="text-ok-text" aria-hidden />
      <Tooltip content={formatFullDateTime(ack.at)} focusable><span className="tabular-nums">{ackLabel(ack)}</span></Tooltip>
      {canWithdraw && (
        <Button size="sm" variant="quiet" loading={busy} onClick={() => void withdraw()}>확인 처리 취소</Button>
      )}
    </span>
  );
}
