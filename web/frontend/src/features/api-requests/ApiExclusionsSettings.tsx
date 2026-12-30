import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, FOLD_SUMMARY, FoldChevron, Textarea } from '../../components/common';
import { useLeaveGuard, withinTab } from '../../hooks/useLeaveGuard';
import { api } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';

export function ApiExclusionsSettings({ serviceId, paths, onSaved }: { serviceId: string; paths: string[]; onSaved: (paths: string[]) => void }) {
  const [draft, setDraft] = useState(() => paths.join('\n'));
  const [saved, setSaved] = useState(() => paths.join('\n'));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = useLeaveGuard(draft !== saved && !saving, withinTab);
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await api.setObservedServiceApiExclusions(serviceId, draft.split('\n').map(path => path.trim()).filter(Boolean));
      const normalized = (result.paths ?? []).join('\n');
      setDraft(normalized);
      setSaved(normalized);
      onSaved(result.paths ?? []);
      toast.success('API 요청 제외 경로를 저장했습니다');
    } catch (error) {
      // 실패는 저장 버튼 위 문단 하나로 말한다. 같은 문장을 토스트로 한 번 더 띄우면 화면 낭독기가 두 번 읽었다.
      setError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };
  // 접힘 줄은 머리말의 `연결 정보`와 같은 모양이다(브라우저 기본 ▼ 대신 꺾쇠). 편집은 672px 안에 두고 저장·취소는 왼쪽이다:
  // 전체 폭 입력의 오른쪽 끝 저장은 입력 시작선에서 1000px 넘게 떨어졌고, 같은 화면 수집 레벨 편집과 반대편이었다.
  return <><details className="group">
    <summary className={FOLD_SUMMARY}>API 요청 제외 경로 {paths.length}개<FoldChevron /></summary>
    <div className="mt-2 max-w-2xl space-y-heading">
      <p className="max-w-2xl type-body text-text-muted">입력한 경로의 요청은 앞으로 API 요청으로 저장하지 않습니다. 한 줄에 하나씩 입력하세요. 끝에 *를 붙이면 그 경로로 시작하는 요청을 모두 제외합니다. 트레이스는 계속 저장합니다.</p>
      <Textarea mono className="min-h-28 resize-y" aria-label="API 요청 제외 경로" value={draft} onChange={event => setDraft(event.target.value)} placeholder={'/health\n/internal/*'} />
      {error && <p role="alert" className="type-body text-crit-text">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void save()} disabled={draft === saved} loading={saving}>저장</Button>
        <Button size="sm" variant="quiet" onClick={() => { setDraft(saved); setError(null); }} disabled={draft === saved}>취소</Button>
      </div>
    </div>
  </details>{leave.dialog}</>;
}
