import { useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { LoaderCircle } from 'lucide-react';
import { getErrorMessage } from '../../../utils/errors';
import { api, type AlertRule, type NotificationChannel } from '../../../services/api';
import { alertTargetInitial, type AlertTarget } from '../alertTarget';
import { AlertRuleForm, type AlertRuleFormInitial } from './AlertRuleForm';
import { FormSidePanel } from '../../../components/common/FormSidePanel';
import { FormActions } from './FormLayout';

/**
 * 규칙 탭의 추가·수정 슬라이드 패널. 여는 함수와 패널 요소를 함께 돌려준다.
 *
 * 수정은 목록 행에 없는 channelIds까지 받으려고 규칙을 다시 읽는다. 그 응답이 늦게 오는 사이
 * 패널을 닫고 다른 규칙을 열 수 있으므로, 패널을 열고 닫을 때마다 `session`을 올리고
 * 응답은 자기 번호가 아직 최신일 때만 반영한다. 예전에는 늦은 응답이 새로 연 규칙의 폼을
 * 앞 규칙 값으로 덮어(저장하면 앞 규칙이 바뀌었다) 실패 응답이면 새 폼을 닫았다.
 */
export function useRuleFormPanel({ channels, target, onSaved }: {
  channels: NotificationChannel[];
  target?: AlertTarget | null;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rule, setRule] = useState<AlertRule | undefined>(undefined);
  const [initial, setInitial] = useState<AlertRuleFormInitial | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const session = useRef(0);

  const isEdit = editingId !== null;
  const loading = isEdit && !rule;

  const close = () => {
    session.current++;
    setOpen(false);
    setEditingId(null);
    setRule(undefined);
  };

  // 대상 필터가 걸린 목록에서 추가하면 그 대상을 폼에 채운다(A-09).
  const openAdd = (requested?: AlertRuleFormInitial) => {
    session.current++;
    setEditingId(null);
    setRule(undefined);
    setInitial({ ...alertTargetInitial(target ?? null), ...requested });
    setOpen(true);
  };

  const openEdit = async (row: AlertRule) => {
    const mine = ++session.current;
    setEditingId(row.id);
    setRule(undefined);
    setOpen(true);
    try {
      const full = await api.getAlertRuleById(row.id);
      if (mine === session.current) setRule(full);
    } catch (error) {
      if (mine !== session.current) return;
      toast.error(getErrorMessage(error));
      close();
    }
  };

  const panel = (
    <FormSidePanel
      open={open}
      title={isEdit ? '알림 규칙 수정' : '새 알림 규칙'}
      onClose={close}
      // 제출 버튼은 form="alert-rule-form"으로 폼을 가리킨다.
      footer={<FormActions formId="alert-rule-form" isEdit={isEdit} isSubmitting={isSubmitting} disabled={loading} onCancel={close} />}
    >
      {loading ? (
        <div className="flex min-h-40 items-center justify-center">
          <LoaderCircle size={20} className="text-text animate-spin" />
        </div>
      ) : (
        <AlertRuleForm
          rule={rule}
          initial={initial}
          channels={channels}
          onSuccess={() => { close(); onSaved(); }}
          onCancel={close}
          onSubmittingChange={setIsSubmitting}
        />
      )}
    </FormSidePanel>
  );

  return { openAdd, openEdit, panel };
}
