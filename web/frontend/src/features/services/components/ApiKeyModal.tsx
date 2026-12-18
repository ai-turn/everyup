import { useEffect, useRef, useState } from 'react';
import { Button, ConfirmDialog, IconButton, SecretBox } from '../../../components/common';
import { api } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { toast } from 'react-hot-toast';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { Info, RefreshCw, X } from 'lucide-react';
import { Skeleton } from '../../../components/skeleton';

interface Props {
  agentId: string;
  agentName: string;
  onClose: () => void;
  onRotated?: () => void;
}

// Shows a project's full API key (decrypted server-side) with copy + rotate.
export function ApiKeyModal({ agentId, agentName, onClose, onRotated }: Props) {
  // 네이티브 모달 대화 상자: 이름(aria-labelledby), Tab 가두기, 닫으면 연 버튼으로 포커스(다른 대화 상자와 같다).
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(true, dialogRef);
  const [loading, setLoading] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [available, setAvailable] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [rotating, setRotating] = useState(false);

  useEffect(() => {
    let active = true;
    api.getAgentKey(agentId)
      .then((res) => {
        if (!active) return;
        setApiKey(res.apiKey);
        setAvailable(res.available);
      })
      .catch((err) => { if (active) toast.error(getErrorMessage(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [agentId]);

  const handleRotate = async () => {
    setConfirmRotate(false);
    setRotating(true);
    try {
      const res = await api.rotateAgentKey(agentId);
      setApiKey(res.apiKey);
      setAvailable(true);
      toast.success('새 API Key가 발급됐습니다');
      onRotated?.();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setRotating(false);
    }
  };

  return (
    <>
    <dialog
      ref={dialogRef}
      aria-labelledby="agent-api-key-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className={`m-auto w-full max-w-md rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}
      {...backdropDismiss(onClose)}
    >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-border">
          <h2 id="agent-api-key-title" className="min-w-0 break-words type-card-title text-text">
            {agentName} · API Key
          </h2>
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" className="-mr-2" onClick={onClose} />
        </div>

        <div className="modal-body p-6 space-y-item">
          {loading ? (
            <Skeleton className="h-16 rounded-lg" />
          ) : available ? (
            // Docker Collector에 넣는 값은 환경 변수 줄이다. 키만 따로 보이던 상자는 같은 64자를 두 번 늘어놓아 어느 쪽을 복사할지 고르게 했다.
            <div className="space-y-label">
              <p className="type-label text-text">Docker Collector 환경 변수</p>
              <SecretBox value={`EVERYUP_AGENT_API_KEY=${apiKey}`} label="Docker Collector 환경 변수" toastMessage="환경 변수를 복사했습니다" />
            </div>
          ) : (
            <div className="flex items-start gap-3 p-4 rounded-md bg-surface-hover">
              <Info className="text-attn-text icon-lead" />
              <p className="type-body text-text-muted">
                이 Docker Collector는 키 저장 기능 이전에 생성되어 기존 키를 조회할 수 없습니다. 재발급하면 새 키가 발급됩니다.
              </p>
            </div>
          )}

        </div>
        {/* 바닥은 다른 대화 상자와 같은 틀이다(DESIGN.md §7). 재발급은 지금 키를 바로 무효화하니 본문의 큰 버튼이 아니라 보조 자리에 둔다. */}
        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          {!loading && (
            <Button variant="secondary" onClick={() => setConfirmRotate(true)} loading={rotating}>
              <RefreshCw />
              API Key 재발급
            </Button>
          )}
          <Button onClick={onClose}>닫기</Button>
        </div>
    </dialog>
      {/* 확인 창은 바깥 창의 형제다: 안에 두면 확인 창의 Escape·클릭이 바깥 창의 닫기로도 전해질 수 있다. */}
      <ConfirmDialog
        isOpen={confirmRotate}
        onClose={() => setConfirmRotate(false)}
        onConfirm={() => void handleRotate()}
        title="API Key를 재발급할까요?"
        message={`'${agentName}' Docker Collector의 기존 키는 즉시 무효화되며, Docker Collector 설정을 새 키로 교체해야 합니다.`}
        confirmLabel="API Key 재발급"
        isProcessing={rotating}
      />
    </>
  );
}
