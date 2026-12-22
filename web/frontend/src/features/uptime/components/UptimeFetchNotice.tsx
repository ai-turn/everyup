import { LoadErrorBanner } from '../../../components/common';
import { objectParticle } from '../../incidents/ackText';

/** 업타임 카드 안의 조회 실패. 다른 섹션과 같은 `{대상}을 불러오지 못했습니다` + 다시 시도다(DESIGN.md §2.8). */
export function UptimeFetchNotice({ source, onRetry, retrying = false, kept = true }: { source: string; onRetry: () => void; retrying?: boolean;
  /** 이전에 불러온 데이터가 화면에 남아 있다. */
  kept?: boolean;
}) {
  return (
    <LoadErrorBanner inline title={`${source}${objectParticle(source)} 불러오지 못했습니다`}
      message={kept ? '이전에 불러온 데이터를 보여 줍니다.' : undefined} onRetry={onRetry} retrying={retrying} />
  );
}
