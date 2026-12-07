import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { api, type NotificationChannel } from '../../services/api';
import { ChannelForm } from '../../features/alerts/components/ChannelForm';
import { FormActions } from '../../features/alerts/components/FormLayout';
import { getErrorMessage } from '../../utils/errors';

export function ChannelFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const [channel, setChannel] = useState<NotificationChannel | undefined>();
  const [loading, setLoading] = useState(isEdit);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      try {
        const list = await api.getNotificationChannels();
        if (cancelled) return;
        const found = list.find(c => c.id === id);
        if (!found) {
          toast.error('채널을 찾을 수 없습니다');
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
  }, [id, navigate]);

  const goBack = () => navigate('/alerts');

  useBreadcrumb([{ label: loading ? '…' : isEdit ? (channel?.name ?? '수정') : '새 채널' }]);

  const title = isEdit
    ? '채널 편집'
    : '채널 추가';

  return (
    // 높이를 계산하지 않고 자연 높이로 둔다. 제출 바는 본문 스크롤 영역의 바닥에 sticky로 붙는다(모바일은 하단 내비 위).
    // 예전 데스크톱은 lg:h-[calc(100dvh-7.25rem)]에 고정하고 폼만 따로 스크롤해서, 본문 스크롤바 안에 둘째 세로 스크롤바가 생겼다(DESIGN.md §3.9).
    // 모바일은 데모 배너처럼 위에 붙는 크롬이 늘면 같은 계산이 틀려 제출 바가 BottomNavMobile 뒤로 숨었다.
    // 자체 breadcrumb은 AppHeader로 옮겼다 — `채널` 크럼은 `알림`과 목적지가 같아 뺐다.
    // 음수 마진은 본문 래퍼(`p-4 sm:px-6 sm:py-5`)의 패딩을 **정확히** 되돌리는 값이어야
    // 한다. 이전 `md:-m-8`은 존재하지 않는 32px 패딩을 가정해 8px 더 당겼고, 그만큼
    // AppHeader breadcrumb보다 왼쪽으로 튀어나가 있었다.
    <div className="-m-4 sm:-mx-6 sm:-my-6 lg:-mx-8 lg:-mt-7 lg:-mb-10 flex flex-col bg-bg">
      {/* Page header */}
      <header className="flex-none px-6 py-3 bg-surface">
        {/* G안: 제목만 둔다. 수정 중이면 채널 이름을 흐린 글자로 붙인다. */}
        <h1 className="type-page-title text-text">{title}{isEdit && channel?.name && <span className="type-body text-text-faint"> {channel.name}</span>}</h1>
      </header>

      {/* Form body */}
      {/* 단계 카드를 걷어 내 본문이 화면 끝에 붙지 않도록 헤더와 같은 좌우 여백을 준다(DESIGN.md §3.1). */}
      <div className="px-6 py-5">
        {loading ? (
          <div className="flex items-center justify-center h-full py-16 text-text-muted">
            <div className="w-8 h-8 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
          </div>
        ) : (
          <ChannelForm
            channel={channel}
            onSuccess={goBack}
            onCancel={goBack}
            onSubmittingChange={setIsSubmitting}
          />
        )}
      </div>

      {/* 제출 바는 데스크톱 사이드 패널(FormSidePanel)과 같은 자리 — 하단 우측 (DESIGN.md §7) */}
      {/* data-sticky-submit: 본문 스크롤러(MainLayout)가 이 줄 높이만큼 scroll-padding을 더 둔다. Tab으로 내려간 칸이 이 줄 밑에 숨지 않는다. */}
      <footer
        data-sticky-submit
        className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-raised flex-none flex items-center justify-end gap-2 border-t border-border bg-surface px-5 py-3 lg:bottom-0"
      >
        <FormActions formId="channel-form" isEdit={isEdit} isSubmitting={isSubmitting} disabled={loading} onCancel={goBack} />
      </footer>
    </div>
  );
}
