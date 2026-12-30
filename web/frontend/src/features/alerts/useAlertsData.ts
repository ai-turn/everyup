import { useCallback } from 'react';
import { useLoaded } from '../../hooks/useLoaded';
import { api, type NotificationChannelHealth } from '../../services/api';

/** 채널 ID → 최근 7일 발송 현황. */
export type ChannelHealth = Record<string, NotificationChannelHealth>;

const readHealth = async (): Promise<ChannelHealth> =>
  Object.fromEntries((await api.getNotificationChannelHealth(7)).map((row) => [row.channelId, row]));

/** 알림 화면의 규칙·채널·채널별 발송 현황. 데스크톱과 모바일 보기가 같은 값을 본다(A-14). */
export function useAlertsData() {
  const rules = useLoaded(api.getAlertRules);
  const channels = useLoaded(api.getNotificationChannels);
  const health = useLoaded(readHealth);
  const { reload: loadChannels } = channels, { reload: loadHealth } = health;
  const reloadChannels = useCallback(() => { void loadChannels(); void loadHealth(); }, [loadChannels, loadHealth]);
  return { rules, channels, health, reloadChannels };
}

export type AlertsData = ReturnType<typeof useAlertsData>;

/** 아직 한 번도 답을 받지 못했다(실패도 아니다). 뼈대를 그린다. */
export const firstLoading = ({ data, error }: { data: unknown; error: string | null }) => data === undefined && error === null;
