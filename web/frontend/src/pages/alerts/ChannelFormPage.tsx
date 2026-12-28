import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { api, type NotificationChannel } from '../../services/api';
import { PageHeader } from '../../components/common';
import { ChannelForm } from '../../features/alerts/components/ChannelForm';
import { FormActions } from '../../features/alerts/components/FormLayout';
import { LoadingState } from '../../features/alerts/components/LoadingState';
import { useIsAdmin } from '../../contexts/AuthContext';
import { getErrorMessage } from '../../utils/errors';

export function ChannelFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const isAdmin = useIsAdmin();
  const [channel, setChannel] = useState<NotificationChannel | undefined>();
  const [loading, setLoading] = useState(isEdit);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!id || !isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const list = await api.getNotificationChannels();
        if (cancelled) return;
        const found = list.find(c => c.id === id);
        if (!found) {
          // 알림의 `채널 수정` 링크는 발송 이력에 남은 채널을 가리킨다. 그 사이 지워졌을 수 있다(alerts#83).
          toast.error('채널을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.');
          navigate('/alerts');
          return;
        }
        setChannel(found);
      } catch (error) {
        toast.error(getErrorMessage(error));
        navigate('/alerts');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, isAdmin, navigate]);

  const goBack = () => navigate('/alerts');

  useBreadcrumb([{ label: loading ? '…' : isEdit ? (channel?.name ?? '수정') : '채널 추가' }]);

  // 읽기 전용 계정은 채널을 추가하거나 수정할 수 없다. 폼을 다 채운 뒤 거절하지 않게 `/servers/new`처럼 목록으로 보낸다.
  if (!isAdmin) return <Navigate to="/alerts?tab=channels" replace />;

  return (
    // 본문 래퍼(MainLayout, `p-4 sm:px-6 lg:px-8`)의 여백을 그대로 쓴다. 예전에는 음수 마진으로 래퍼 여백을 되돌리고
    // 자기 px-6을 다시 둬서 다른 화면과 왼쪽 정렬선이 어긋났다(alerts#37). 제출 바만 래퍼 여백까지 펼친다.
    // 높이를 계산하지 않고 자연 높이로 둔다. 제출 바는 본문 스크롤 영역의 바닥에 sticky로 붙는다(모바일은 하단 내비 위).
    <div className="page-stack">
      {/* 수정 중이면 채널 이름을 제목 옆의 흐린 글자로 붙인다. */}
      <PageHeader title={isEdit ? '채널 수정' : '채널 추가'} titleNote={isEdit ? channel?.name : undefined} />

      <div>
        {loading ? (
          <LoadingState label="채널" />
        ) : (
          <ChannelForm
            channel={channel}
            onSuccess={goBack}
            onCancel={goBack}
            onSubmittingChange={setIsSubmitting}
            stepHeading="h2"
          />
        )}
      </div>

      {/* 제출 바는 데스크톱 사이드 패널(FormSidePanel)과 같은 자리 — 하단 우측 (DESIGN.md §7). 래퍼 여백만큼 양옆·아래로 펼친다. */}
      {/* data-sticky-submit: 본문 스크롤러(MainLayout)가 이 줄 높이만큼 scroll-padding을 더 둔다. Tab으로 내려간 칸이 이 줄 밑에 숨지 않는다. */}
      <footer
        data-sticky-submit
        className="sticky bottom-(--bottom-nav) z-raised -mx-4 -mb-4 flex-none bg-bg px-4 sm:-mx-6 sm:-mb-6 sm:px-6 lg:bottom-0 lg:-mx-8 lg:-mb-10 lg:px-8"
      >
        {/* 바탕은 틀의 여백까지 덮고, 위 선은 다른 구분선처럼 본문 틀의 양 끝에서 끝난다(DESIGN.md §3.3). */}
        <div className="flex items-center justify-end gap-2 border-t border-border py-3">
          <FormActions noun="채널" formId="channel-form" isEdit={isEdit} isSubmitting={isSubmitting} disabled={loading} onCancel={goBack} />
        </div>
      </footer>
    </div>
  );
}
