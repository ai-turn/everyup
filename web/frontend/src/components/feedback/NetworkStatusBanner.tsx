import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { WifiOff } from 'lucide-react';

export function NetworkStatusBanner() {
  const { isOnline } = useNetworkStatus();

  if (isOnline) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-overlay bg-crit text-bg py-2 px-4">
      <div className="flex items-center justify-center gap-2 type-control">
        <WifiOff className="animate-pulse" />
        <span>서버와 연결이 끊어졌습니다. 재연결 시도 중…</span>
      </div>
    </div>
  );
}
