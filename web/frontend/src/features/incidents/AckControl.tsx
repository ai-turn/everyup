import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Check } from 'lucide-react';
import { Button, Tooltip } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api, type Acknowledgement } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatFullDateTime, formatIncidentTime } from '../../utils/incidentFormat';
import { ackDetail, ackLabel } from './ackText';

/** 해제는 확인한 본인과 관리자만(서버가 막는다). 데모에는 로그인이 없어 관리자로 본다. */
function useCanWithdraw(ack?: Acknowledgement): boolean {
  const { user, isAdmin } = useAuth();
  return Boolean(ack) && (isAdmin || (ack?.byUserId !== undefined && ack.byUserId === user?.user_id));
}

/**
 * 진행 중 장애의 `장애 확인`(목업 "장애 확인·반복 알림" A안: 줄 안의 버튼, 메모는 2차). 누르면 그 자리가
 * "김민준이 12:41에 확인"으로 바뀌고 반복 알림이 멈춘다. 읽기 전용 계정도 누를 수 있다(서버의 예외 목록).
 * `variant="row"`는 장애 이력의 확인 열: 버튼, 또는 이름과 "12:41, 알림 링크" 두 줄.
 */
export function AckControl({ incidentId, ack, variant = 'header', at, onChange }: {
  incidentId: number;
  ack?: Acknowledgement;
  variant?: 'header' | 'row';
  /** 장애 시각(`row`만). 이력 표의 버튼마다 같은 `장애 확인`이 이어지면 어느 장애인지 알 수 없어 이름에 붙인다. */
  at?: string;
  onChange: (ack?: Acknowledgement) => void;
}) {
  const [busy, setBusy] = useState(false);
  const canWithdraw = useCanWithdraw(ack);
  // 누른 버튼은 결과와 함께 사라진다(확인 → 해제, 해제 → 확인). 포커스를 바뀐 자리의 버튼(없으면 그 자리)으로 옮긴다.
  const root = useRef<HTMLSpanElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    const target = root.current?.querySelector<HTMLElement>('button') ?? root.current;
    if (target && !target.matches('button')) target.tabIndex = -1;
    target?.focus();
  }, [ack]);
  const run = async (action: () => Promise<{ ack?: Acknowledgement }>) => {
    setBusy(true);
    try {
      const next = (await action()).ack;
      moveFocus.current = root.current?.contains(document.activeElement) ?? false;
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
      <span ref={root} className="inline-flex items-center gap-2">
        {variant === 'header' && <span className="text-text-faint">맡은 사람 없음</span>}
        <Button size="sm" variant="secondary" loading={busy} aria-label={variant === 'row' && at ? `${formatIncidentTime(at)} 장애 확인` : undefined}
          onClick={() => void acknowledge()}><Check />장애 확인</Button>
      </span>
    );
  }
  if (variant === 'row') {
    return (
      <span ref={root} className="block min-w-0">
        <Tooltip content={formatFullDateTime(ack.at)} focusable>
          <span className="block min-w-0">
            <span className="block wrap-anywhere text-text">{ack.by}</span>
            <span className="block type-caption-stack tabular-nums text-text-muted">{ackDetail(ack)}</span>
          </span>
        </Tooltip>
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
