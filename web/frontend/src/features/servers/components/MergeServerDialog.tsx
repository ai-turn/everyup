import { useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, IconButton, OptionText } from '../../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { api, type MergeInfrastructure } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { capabilityUnverified, countTargets, hasTargets, mergeRules, targetCountLabels, type ServerRow } from '../serverStatus';
import { InfraSourceChoice } from './InfraSourceChoice';
import { TargetCountList } from './TargetCountList';
import { X } from 'lucide-react';

const INFRA_SOURCE_EFFECTS: Record<MergeInfrastructure, string> = {
  docker: 'OpenTelemetry Collector 연결을 중지합니다. 수집한 데이터는 그대로 남습니다.',
  otel: 'Docker Collector의 수집 범위에서 인프라를 제외합니다. 합친 뒤 서버에서 적용 명령을 한 번 실행하세요.',
};

/**
 * 다른 서버들을 이 서버로 가져온다. 선택한 서버의 대상은 이 서버로 옮겨지고 선택한 서버는 삭제된다.
 * Docker 서버도 합친다(같은 호스트, ADR 0012): Docker Collector는 결과 서버에 하나만 남고, Docker Collector와 OpenTelemetry
 * Collector가 둘 다 인프라를 수집하게 되면 하나를 고른다.
 */
export function MergeServerDialog({ row, rows, initialSelected = [], onClose, onReload, onMerged }: {
  row: ServerRow;
  rows: ServerRow[];
  /** 처음부터 고른 서버(개요의 같은 호스트 제안). */
  initialSelected?: string[];
  onClose: () => void;
  /** 실패한 뒤에 서버 데이터를 다시 불러온다. 창은 열어 둔다. */
  onReload: () => void;
  /** 모두 합쳤다. 창을 닫고 서버 데이터를 다시 불러오는 것은 화면이 한다. OpenTelemetry를 골랐으면 적용 명령을 안내한다. */
  onMerged: (infrastructure?: MergeInfrastructure) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(true, dialogRef);
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set(initialSelected));
  const [infraSource, setInfraSource] = useState<MergeInfrastructure | null>(null);
  // 출처를 고르지 않고 합치기를 눌렀다. 고르면 안내가 사라진다.
  const [sourceMissing, setSourceMissing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Docker Collector가 있는 서버는 아직 합칠 수 없다(백엔드 409 SERVER_HAS_DOCKER, 같은 호스트 합치기는 통합 3단계).
  const candidates = rows
    .filter((candidate) => candidate.server.id !== row.server.id)
    .sort((a, b) => a.server.name.localeCompare(b.server.name));
  // 다시 불러온 뒤 사라진 서버(이미 합쳐진 서버)는 선택에서도 빠진다.
  const selected = candidates.filter((candidate) => checked.has(candidate.server.id));

  // 서버 하나에 인프라 리소스는 하나다. 인프라 목록을 모르면 미리 막지 않고 백엔드의 거부(409)에 맡긴다.
  // 이전 목록인 인프라도 모르는 것으로 본다(그 사이에 옮겨졌을 수 있다).
  const infraUnknown = rows.some((candidate) => capabilityUnverified(candidate, 'infrastructure'));
  // 서버 하나에 Docker Collector는 하나다(백엔드 409 SERVER_HAS_TWO_DOCKER). 고른 것이 있으면 다른 Docker 서버는 고를 수 없다.
  const { blockedBy, needsInfraSource } = mergeRules(row, selected, checked, infraUnknown);
  const infrastructure = needsInfraSource ? infraSource ?? undefined : undefined;

  const leave = useLeaveGuard(!merging && (infraSource !== null || checked.size !== initialSelected.length || initialSelected.some((id) => !checked.has(id))));

  const summaryOf = (candidate: ServerRow) => {
    const labels = targetCountLabels(countTargets(candidate.targets));
    if (labels.length > 0) return labels.join(', ');
    return candidate.unknownCapabilities.length > 0 || candidate.staleCapabilities.length > 0 ? '대상 확인 불가' : '대상 없음';
  };

  const toggle = (id: string) => setChecked((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (selected.length === 0) return;
    if (needsInfraSource && !infraSource) {
      setSourceMissing(true);
      dialogRef.current?.querySelector<HTMLInputElement>('input[name="infrastructure-source"]')?.focus();
      return;
    }
    setMerging(true);
    setError(null);
    // 차례로 합친다. 같은 서버로 동시에 옮기면 인프라 충돌 검사가 서로를 보지 못한다.
    let merged = 0;
    for (const candidate of selected) {
      try {
        // 차례로 호출하는 것이 요구 사항이다(위 주석). 병렬로 바꾸지 않는다.
        // react-doctor-disable-next-line async-await-in-loop
        await api.mergeServer(candidate.server.id, row.server.id, infrastructure);
        merged += 1;
        // 다시 불러오기가 끝나기 전이나 실패한 뒤에 재시도해도 이미 합쳐진 서버로 요청하지 않게 선택에서 바로 뺀다.
        setChecked((current) => {
          const next = new Set(current);
          next.delete(candidate.server.id);
          return next;
        });
      } catch (cause) {
        setError(`${merged > 0 ? `서버 ${merged}대를 합친 뒤 ` : ''}${candidate.server.name} 서버를 합치지 못했습니다. ${getErrorMessage(cause)}`);
        setMerging(false);
        onReload();
        return;
      }
    }
    toast.success(`서버 ${merged}대를 합쳤습니다`);
    onMerged(infrastructure);
  };

  const knownTargets = selected.some((candidate) => hasTargets(candidate.targets));
  const unknownTargets = selected.some((candidate) => candidate.unknownCapabilities.length > 0 || candidate.staleCapabilities.length > 0);

  return (
    // 배경 클릭은 보조 수단이다. Escape와 닫기·취소 버튼이 키보드에서 같은 일을 한다.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby="merge-server-title"
      onCancel={(event) => { event.preventDefault(); if (!merging) leave.dismiss(onClose); }}
      {...backdropDismiss(() => { if (!merging) leave.dismiss(onClose); })}
      className={`m-auto w-full max-w-lg rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}
    >
      <form onSubmit={(event) => void submit(event)}>
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          {/* 머리는 제목만 둔다: 다른 창과 같은 65px이라 서버 설정에서 넘어와도 제목 자리가 그대로다. 결과 문장은 본문 첫 줄이다. */}
          <h2 id="merge-server-title" className="type-section-title text-text">다른 서버 합치기</h2>
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={() => leave.dismiss(onClose)} disabled={merging} />
        </div>
        <div className="modal-body">
        <fieldset className="min-w-0 space-y-heading p-6">
          <p className="type-body text-text-muted">선택한 서버의 대상을 모두 이 서버로 옮기고, 선택한 서버는 삭제합니다.</p>
          {candidates.length === 0 ? (
            <p className="type-body text-text-muted">합칠 다른 서버가 없습니다.</p>
          ) : (
            <div>
              <h3 id="merge-server-choices" className="mb-label type-label text-text-muted">합칠 서버 ({candidates.length}대)</h3>
              {/* 고른 결과(옮겨질 대상)가 목록 아래에 바로 보이도록 목록만 스크롤하고, 넘치면 끝 표식(scroll-fade-y)을 둔다.
                  높이는 화면 높이를 따른다(최대 384px): 240px 고정이면 1920×1080에서도 4줄 반만 보이고 창 아래가 비었다. */}
              <ul aria-labelledby="merge-server-choices" data-scroll-y className="scroll-fade-y -mx-2 max-h-[min(24rem,40dvh)] overflow-y-auto overscroll-contain">
                {candidates.map((candidate) => {
                  const reason = blockedBy(candidate);
                  const disabled = Boolean(reason);
                  return (
                    <li key={candidate.server.id}>
                      <label className={`flex min-h-11 items-start gap-3 rounded-md px-2 py-2 sm:min-h-9 sm:py-1.5 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-hover-fill active:bg-press-fill'}`}>
                        <input type="checkbox" checked={checked.has(candidate.server.id)} disabled={disabled} onChange={() => toggle(candidate.server.id)}
                          className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed" />
                        <OptionText title={candidate.server.name} disabled={disabled}
                          description={reason ?? `${candidate.targets.docker ? 'Docker Collector, ' : ''}${summaryOf(candidate)}`} />
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {infraUnknown && <p className="type-body text-text-muted">인프라 정보를 불러오지 못해 합칠 수 없는 서버를 미리 표시하지 못했습니다.</p>}
          {/* 두 번 수집하지 않도록 하나를 고른다. 고르기 전에는 합치지 않는다. */}
          {needsInfraSource && <InfraSourceChoice value={infraSource} onChange={(source) => { setInfraSource(source); setSourceMissing(false); }} descriptions={INFRA_SOURCE_EFFECTS}
            error={sourceMissing && !infraSource ? '인프라를 수집할 Collector를 선택하세요.' : undefined} />}
          {selected.length > 0 && (
            <div className="space-y-label" aria-live="polite">
              <p className="type-body text-text">
                {knownTargets ? '다음 대상이 이 서버로 옮겨집니다.'
                  : unknownTargets ? '대상 목록을 불러오지 못해 옮겨질 대상을 확인하지 못했습니다.'
                    : '옮길 대상이 없습니다.'}
              </p>
              <TargetCountList rows={selected} />
              <p className="type-body text-text">선택한 서버 {selected.length}대는 삭제됩니다.</p>
            </div>
          )}
          {error && <p role="alert" className="type-body text-crit-text">{error}</p>}
        </fieldset>
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={merging}>취소</Button>
          {/* 선택한 서버가 삭제되는 동작이다(DESIGN.md §7 삭제 확인). */}
          <Button type="submit" variant="danger" loading={merging} disabled={selected.length === 0}>서버 합치기</Button>
        </div>
      </form>
      {leave.dialog}
    </dialog>
  );
}
