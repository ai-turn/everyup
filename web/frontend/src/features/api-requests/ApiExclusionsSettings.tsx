import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, Textarea } from '../../components/common';
import { api } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';

export function ApiExclusionsSettings({ serviceId, paths, onSaved }: { serviceId: string; paths: string[]; onSaved: (paths: string[]) => void }) {
  const [draft, setDraft] = useState(() => paths.join('\n'));
  const [saved, setSaved] = useState(() => paths.join('\n'));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await api.setObservedServiceApiExclusions(serviceId, draft.split('\n').map(path => path.trim()).filter(Boolean));
      const normalized = (result.paths ?? []).join('\n');
      setDraft(normalized);
      setSaved(normalized);
      onSaved(result.paths ?? []);
      toast.success('API 제외 경로를 저장했습니다');
    } catch (error) {
      // 실패는 저장 버튼 위 문단 하나로 말한다. 같은 문장을 토스트로 한 번 더 띄우면 화면 낭독기가 두 번 읽었다.
      setError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };
  return <details>
    <summary className="cursor-pointer type-label text-text">API 제외 경로 {paths.length}개</summary>
    <div className="mt-4 space-y-heading">
      <p className="max-w-2xl type-body text-text-muted">이 경로로 들어온 요청은 앞으로 API 요청 목록에 넣지 않습니다. 한 줄에 경로 하나를 적고, 끝에 *를 붙이면 그 경로로 시작하는 요청을 모두 뺍니다. 트레이스는 그대로 저장합니다.</p>
      <Textarea mono className="min-h-28 resize-y" aria-label="API 제외 경로" value={draft} onChange={event => setDraft(event.target.value)} placeholder={'/health\n/internal/*'} />
      {error && <p role="alert" className="type-body text-crit-text">{error}</p>}
      <div className="flex justify-end"><Button onClick={() => void save()} disabled={draft === saved} loading={saving}>저장</Button></div>
    </div>
  </details>;
}
