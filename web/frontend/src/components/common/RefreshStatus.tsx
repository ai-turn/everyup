import { useContext, useEffect, useState } from 'react';
import { ControlDefaultsContext } from './controlSize';
import { RefreshIconButton } from './IconButton';
import { Toggle } from './Toggle';
import { Tooltip } from './Tooltip';
import { formatAgo, formatClock, formatFullDateTime } from '../../utils/incidentFormat';

interface Props {
  /** 마지막으로 모두 불러오는 데 성공한 시각. 없으면(화면이 그려진 뒤) 아직 한 번도 다 불러오지 못한 것이다. */
  updatedAt: Date | null;
  /** 지난 시간을 보고 있다. 새 값이 오지 않으므로 갱신 시각 대신 그 말을 하고 자동 갱신은 꺼져 있다. 켜면 최근으로 돌아온다(부르는 쪽이 옮긴다). */
  past?: boolean;
  /** 가장 최근 갱신에서 일부라도 불러오지 못했다. 점이 주의 색이 되고 `갱신 실패`가 앞에 붙는다. */
  failed?: boolean;
  /** 둘 다 없으면 자동 갱신 스위치를 그리지 않는다(서버 목록은 갱신 시각과 새로고침만 보인다). */
  autoRefresh?: boolean;
  onAutoRefreshChange?: (enabled: boolean) => void;
  /** 있으면 갱신 시각 바로 뒤에 새로고침 아이콘 버튼을 둔다. */
  onRefresh?: () => void;
  /** 다시 불러오는 중이다. 아이콘이 회전하고 눌리지 않는다. */
  refreshing?: boolean;
  /** 좁은 화면에서 기간 선택과 한 줄(44px)에 들어가는 꼴: `● 8초 전`과 `자동`. 낭독되는 이름은 그대로다. */
  short?: boolean;
}

/**
 * 갱신 상태 한 묶음(DESIGN.md §4.1, G안): `● 마지막 갱신 8초 전`, 새로고침, 30초 자동 갱신 스위치. 메뉴 첫 화면은 상단 줄 오른쪽,
 * 상세 화면은 머리말 상태 줄의 오른쪽 끝이다. 점은 자동 갱신이 켜져 있으면 초록, 꺼져 있으면 회색, 갱신에 실패했으면 주의 색이다.
 * 실패하면 `갱신 실패 · 마지막 갱신 2분 전`처럼 마지막으로 성공한 시각을 말한다(모르는 상태를 방금 갱신한 것처럼 보이지 않게).
 * 색은 점 하나에만 싣고 글자는 칠하지 않는다(§5.3). 같은 일을 화면·툴팁·낭독 모두 `갱신`이라 부른다(`확인`은 확인 처리이다).
 *
 * 화면 낭독기: 지난 시간은 1초마다 바뀌므로 읽히지 않고, 갱신 시각은 늘 읽을 수 있는 글자(`data-refresh-stamp`)로 둔다.
 * 알림(aria-live)은 사용자가 새로고침을 눌렀을 때, 갱신이 실패했을 때, 실패에서 돌아왔을 때만 한다. 30초마다 저절로 성공한
 * 갱신까지 알리면 화면을 읽는 동안 같은 말이 끼어들었다.
 */
export function RefreshStatus({ updatedAt, past = false, failed: failedProp, autoRefresh, onAutoRefreshChange, onRefresh, refreshing, short = false }: Props) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const live = autoRefresh ?? true;
  // 데스크톱 머리말(ControlDefaultsContext sm)에서는 새로고침 버튼이 32px이라 8px씩 펼치면 상태 줄보다 작아진다.
  const compact = useContext(ControlDefaultsContext).size === 'sm';
  const failed = failedProp || !updatedAt;
  const dot = failed ? 'bg-attn' : live && !past ? 'bg-ok' : 'bg-wait';
  const stamp = failed
    ? `갱신 실패${updatedAt ? `, ${formatClock(updatedAt, true)}에 마지막으로 갱신` : ''}`
    : updatedAt ? `${formatClock(updatedAt, true)} 갱신` : '';

  // 알릴 때만 live 영역의 글자를 바꾼다. 실패는 처음 실패할 때와, 실패 중에 다시 눌러 또 실패할 때 알린다.
  // 값이 바뀐 렌더에서 바로 정한다(effect에서 setState하면 한 번 더 그린다).
  const at = updatedAt?.getTime();
  const failedNow = Boolean(failedProp);
  const busy = Boolean(refreshing);
  const [seen, setSeen] = useState({ at, failed: failedNow, busy });
  const [manual, setManual] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  if (seen.at !== at || seen.failed !== failedNow || seen.busy !== busy) {
    setSeen({ at, failed: failedNow, busy });
    if (!busy) {
      if (failedNow ? !seen.failed || manual : seen.failed || manual) setAnnouncement(stamp);
      if (manual) setManual(false);
    }
  }

  const stampText = <span className="sr-only" data-refresh-stamp="">{stamp}</span>;
  return (
    // 넓은 화면에서는 새로고침 버튼이 상태 줄(24px)을 키우지 않게 위아래로 펼친다(bleed): 40px이면 8px씩, 머리말의 32px이면 4px씩.
    // 터치 화면은 44px 그대로다.
    <div className={`flex flex-wrap items-center ${short ? 'gap-1.5' : 'gap-2'} ${compact ? 'sm:-my-1' : 'sm:-my-2'}`} role="group" aria-label="데이터 갱신">
      <p className="flex items-center gap-1.5 type-caption tabular-nums text-text-faint">
        <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        {failed && <span aria-hidden="true" className="text-text-muted">{short ? '실패' : '갱신 실패'}</span>}
        {past && !failed ? <span className="text-text-muted">{short ? '지난 시간' : '지난 시간 보는 중'}</span> : updatedAt ? (
          <Tooltip content={`마지막 갱신 ${formatFullDateTime(updatedAt)}`} focusable>
            <span>
              <span aria-hidden="true">{failed && '· '}{short ? '' : '마지막 갱신 '}{formatAgo(updatedAt, now)}</span>
              {stampText}
            </span>
          </Tooltip>
        ) : stampText}
        <span className="sr-only" aria-live="polite">{announcement}</span>
      </p>
      {onRefresh && <RefreshIconButton onClick={() => { setManual(true); onRefresh(); }} refreshing={refreshing} />}
      {onAutoRefreshChange && (
        // 보이는 이름은 `자동 갱신`이고, 스위치의 이름과 툴팁은 그 뒤에 주기를 붙인다(이름이 보이는 글자로 시작한다). 글자를 눌러도 켜고 끈다.
        <label className="flex min-h-11 cursor-pointer items-center gap-1.5 type-caption text-text-muted sm:min-h-6">
          {/* 글자가 스위치 앞이다: 오른쪽 끝에 붙는 묶음에서 끝이 스위치 모양이라 옆 버튼들과 같은 선에 선다. 글자가 끝이면 여백선에 붙어 잘린 듯 보였다. */}
          {short ? '자동' : '자동 갱신'}
          <Toggle checked={Boolean(autoRefresh)} onChange={onAutoRefreshChange} ariaLabel="자동 갱신(30초마다)" title="자동 갱신(30초마다)" />
        </label>
      )}
    </div>
  );
}
