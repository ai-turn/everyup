import { useEffect, useRef, useState } from 'react';
import { Button, ButtonLink, IconButton, OptionText } from '../../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { api, type Server } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { signalList } from '../../telemetry/signals';
import { NEW_SERVER_PATH } from '../serverPaths';
import { Plus, RefreshCwOff, X } from 'lucide-react';

const KIND_NOUN = { monitor: '업타임 모니터', app: '앱', infrastructure: '인프라' } as const;

interface Choices {
  servers: Server[];
  /** 인프라 리소스가 이미 있는 서버. 인프라 리소스를 옮길 때만 채운다. */
  taken: ReadonlySet<string>;
}

/** 대상 하나를 다른 서버로 옮긴다. 인프라 리소스는 서버마다 하나라서 이미 있는 서버를 비활성으로 둔다. */
export function MoveTargetDialog({ kind, targetName, signals = [], currentServerId, onClose, onMove }: {
  kind: 'monitor' | 'app' | 'infrastructure';
  targetName: string;
  /** 앱의 신호. 둘 이상이면 모든 데이터가 함께 옮겨진다고 알린다. */
  signals?: string[];
  currentServerId: string;
  onClose: () => void;
  /** 선택한 서버로 옮긴다. 실패하면 던진다 */
  onMove: (serverId: string) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(true, dialogRef);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = useLeaveGuard(selected !== null && !moving);
  // 고르지 않고 제출하면 이유를 목록 위에 적는다. 제출 버튼을 미리 꺼 두면 왜 안 눌리는지 알 수 없었다.
  const [needsPick, setNeedsPick] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.getServers({ includeDocker: true }),
      kind === 'infrastructure' ? api.getInfrastructureResources() : Promise.resolve([]),
    ]).then(([servers, resources]) => {
      if (!alive) return;
      setChoices({
        servers: (servers ?? []).filter((server) => server.id !== currentServerId).sort((a, b) => a.name.localeCompare(b.name)),
        taken: new Set((resources ?? []).flatMap((resource) => resource.serverId ? [resource.serverId] : [])),
      });
      setLoadError(null);
    }, (cause: unknown) => {
      if (alive) setLoadError(getErrorMessage(cause));
    });
    return () => { alive = false; };
  }, [kind, currentServerId, loadKey]);

  const retry = () => { setLoadError(null); setChoices(null); setLoadKey((key) => key + 1); };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) {
      setNeedsPick(true);
      dialogRef.current?.querySelector<HTMLInputElement>('input[name="move-target-server"]:not(:disabled)')?.focus();
      return;
    }
    setMoving(true);
    setError(null);
    try {
      await onMove(selected);
    } catch (cause) {
      // 대화 상자를 열어 둔 채 알린다. 성공하면 호출한 쪽이 닫는다.
      setError(getErrorMessage(cause));
      setMoving(false);
    }
  };

  const body = loadError ? (
    <div className="space-y-label">
      <p role="alert" className="flex items-start gap-2 type-body text-text">
        <RefreshCwOff className="icon-lead text-attn-text" />서버 목록을 불러오지 못했습니다. {loadError}
      </p>
      <Button type="button" variant="secondary" size="sm" onClick={retry}>다시 시도</Button>
    </div>
  ) : !choices ? (
    <p aria-busy="true" className="type-body text-text-muted">서버 목록을 불러오는 중…</p>
  ) : choices.servers.length === 0 ? (
    <div className="space-y-label">
      <p className="type-body text-text-muted">옮겨 갈 다른 서버가 없습니다.</p>
      <ButtonLink variant="secondary" to={NEW_SERVER_PATH}><Plus />서버 추가</ButtonLink>
    </div>
  ) : (
    <fieldset aria-describedby={needsPick && !selected ? 'move-target-pick' : undefined}>
      <legend className="mb-label type-label text-text-muted">옮겨 갈 서버 ({choices.servers.length}대)</legend>
      {needsPick && !selected && <p id="move-target-pick" className="mb-label type-body text-crit-text">옮겨 갈 서버를 선택하세요.</p>}
      <ul className="-mx-2">
        {choices.servers.map((server) => {
          const disabled = choices.taken.has(server.id);
          return (
            <li key={server.id}>
              <label className={`flex min-h-11 items-start gap-3 rounded-md px-2 py-2 sm:min-h-9 sm:py-1.5 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-hover-fill active:bg-press-fill'}`}>
                <input type="radio" name="move-target-server" value={server.id} checked={selected === server.id} disabled={disabled}
                  onChange={() => setSelected(server.id)} aria-describedby={disabled ? `move-target-taken-${server.id}` : undefined}
                  className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed" />
                <OptionText title={server.name} disabled={disabled} description={disabled && '이미 인프라가 연결되어 있습니다'} descriptionId={`move-target-taken-${server.id}`} />
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );

  return (
    // 배경 클릭은 보조 수단이다. Escape와 닫기·취소 버튼이 키보드에서 같은 일을 한다.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby="move-target-title"
      onCancel={(event) => { event.preventDefault(); if (!moving) leave.dismiss(onClose); }}
      {...backdropDismiss(() => { if (!moving) leave.dismiss(onClose); })}
      className={`m-auto w-full max-w-lg rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}
    >
      <form onSubmit={(event) => void submit(event)}>
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div className="min-w-0">
            <h2 id="move-target-title" className="type-section-title text-text">다른 서버로 옮기기</h2>
            {/* 이름 뒤에 조사를 붙이지 않는다(받침에 따라 을/를이 갈린다). */}
            <p className="mt-intra break-words type-body text-text-muted">옮길 {KIND_NOUN[kind]}: <strong className="font-medium text-text">{targetName}</strong></p>
          </div>
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={() => leave.dismiss(onClose)} disabled={moving} />
        </div>
        <div className="modal-body space-y-heading p-6">
          {kind === 'app' && signals.length > 1 && (
            <p className="type-body text-text-muted">이 앱의 {signalList(signals)} 데이터가 함께 옮겨집니다.</p>
          )}
          {body}
          {error && <p role="alert" className="type-body text-crit-text">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={moving}>취소</Button>
          <Button type="submit" loading={moving} disabled={!choices?.servers.length}>다른 서버로 옮기기</Button>
        </div>
      </form>
      {leave.dialog}
    </dialog>
  );
}
