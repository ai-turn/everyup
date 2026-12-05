import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { Check } from 'lucide-react';
import { Button, Tooltip } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api, type Acknowledgement } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatFullDateTime } from '../../utils/incidentFormat';
import { ackDetail, ackLabel } from './ackText';

/** 해제는 확인한 본인과 관리자만(서버가 막는다). 데모에는 로그인이 없어 관리자로 본다. */
function useCanWithdraw(ack?: Acknowledgement): boolean {
  const { user, isAdmin } = useAuth();
  return Boolean(ack) && (isAdmin || (ack?.byUserId !== undefined && ack.byUserId === user?.user_id));
}

/**
 * 진행 중 장애의 `확인`(목업 "장애 확인·반복 알림" A안: 줄 안의 버튼, 메모는 2차). 누르면 그 자리가
 * "김민준이 12:41에 확인"으로 바뀌고 반복 알림이 멈춘다. 읽기 전용 계정도 누를 수 있다(서버의 예외 목록).
 * `variant="row"`는 장애 이력의 확인 열: 버튼, 또는 이름과 "12:41, 알림 링크" 두 줄.
 */
export function AckControl({ incidentId, ack, variant = 'header', onChange }: {
  incidentId: number;
  ack?: Acknowledgement;
  variant?: 'header' | 'row';
  onChange: (ack?: Acknowledgement) => void;
}) {
  const [busy, setBusy] = useState(false);
  const canWithdraw = useCanWithdraw(ack);
  const run = async (action: () => Promise<{ ack?: Acknowledgement }>) => {
    setBusy(true);
    try {
      onChange((await action()).ack);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const acknowledge = () => run(() => api.ackIncident(String(incidentId)));
  const withdraw = () => run(() => api.unackIncident(String(incidentId)));

  if (!ack) {
    return (
      <span className="inline-flex items-center gap-2">
        {variant === 'header' && <span className="text-text-faint">맡은 사람 없음</span>}
        <Button size="sm" variant="secondary" loading={busy} onClick={() => void acknowledge()}><Check />확인</Button>
      </span>
    );
  }
  if (variant === 'row') {
    return (
      <Tooltip content={formatFullDateTime(ack.at)} focusable>
        <span className="block min-w-0">
          <span className="block truncate text-text">{ack.by}</span>
          <span className="block truncate type-caption tabular-nums text-text-muted">{ackDetail(ack)}</span>
        </span>
      </Tooltip>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <Check className="text-ok-text" aria-hidden />
      <Tooltip content={formatFullDateTime(ack.at)} focusable><span className="tabular-nums">{ackLabel(ack)}</span></Tooltip>
      {canWithdraw && (
        <Button size="sm" variant="quiet" loading={busy} onClick={() => void withdraw()}>해제</Button>
      )}
    </span>
  );
}
