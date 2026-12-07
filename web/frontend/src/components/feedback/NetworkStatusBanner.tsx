import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { WifiOff } from 'lucide-react';

export function NetworkStatusBanner() {
  const { isOnline } = useNetworkStatus();

  if (isOnline) return null;

  return (
    // 브라우저가 오프라인을 알린 것이다: 끊긴 쪽은 이 기기의 네트워크이고, EveryUp이 따로 다시 연결을 시도하지 않는다
    // (연결이 돌아오면 배너가 사라지고 화면은 다음 갱신 때 다시 불러온다). `서버`는 모니터링 대상을 뜻하므로 쓰지 않는다.
    // 깜빡임은 두지 않는다(끝없는 펄스는 머리말 상태등 하나뿐이다).
    <div role="alert" className="fixed top-0 left-0 right-0 z-overlay bg-crit text-bg py-2 px-4">
      <div className="flex items-center justify-center gap-2 type-control">
        <WifiOff aria-hidden="true" />
        <span>인터넷 연결이 끊어졌습니다. 이 기기의 네트워크 연결을 확인하세요.</span>
      </div>
    </div>
  );
}
