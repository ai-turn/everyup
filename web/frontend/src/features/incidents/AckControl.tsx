import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Check } from 'lucide-react';
import { Button, Tooltip } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api, type Acknowledgement } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatFullDateTime } from '../../utils/incidentFormat';
import { ackLabel, ackNote } from './ackText';

/** 해제는 확인한 본인과 관리자만(서버가 막는다). 데모에는 로그인이 없어 관리자로 본다. */
function useCanWithdraw(ack?: Acknowledgement): boolean {
  const { user, isAdmin } = useAuth();
  return Boolean(ack) && (isAdmin || (ack?.byUserId !== undefined && ack.byUserId === user?.user_id));
}

/** 머리말 조작과 상태 줄 사이에서 확인·해제 뒤 포커스를 이어 준다. */
export function AckControl({ incidentId, ack, actionHost, actionSize, onChange }: {
  incidentId: number | string;
  ack?: Acknowledgement;
  actionHost: HTMLElement | null;
  /** 머리말의 32px 조작 옆이면 sm. 포털은 놓인 자리의 ControlDefaultsContext를 받지 못한다. */
  actionSize?: 'sm' | 'md';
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
      toast.error(`${ack ? '장애 확인을 해제하지' : '장애를 확인하지'} 못했습니다. ${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  };
  const acknowledge = () => run(() => api.ackIncident(String(incidentId)));
  const withdraw = () => run(() => api.unackIncident(String(incidentId)));

  if (!ack) {
    return (
      <span ref={root} className="text-text-faint">
        {ackNote()}
        {actionHost && createPortal(
          <Button ref={confirm} size={actionSize} loading={busy} onClick={() => void acknowledge()}><Check />장애 확인</Button>,
          actionHost,
        )}
      </span>
    );
  }
  return (
    <span ref={root} className="inline-flex items-center gap-1.5">
      <Check className="text-ok-text" aria-hidden />
      <Tooltip content={formatFullDateTime(ack.at)} focusable><span className="tabular-nums">{ackLabel(ack)}</span></Tooltip>
      {canWithdraw && (
        <Button size="sm" variant="quiet" loading={busy} onClick={() => void withdraw()}>해제</Button>
      )}
    </span>
  );
}
