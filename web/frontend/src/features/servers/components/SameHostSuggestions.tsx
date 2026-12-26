import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { Button, Section } from '../../../components/common';
import { restoreFocus } from '../../../hooks/useModalDialog';
import { api } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { serverPath } from '../serverPaths';
import { sameHostPairs, type ServerRow } from '../serverStatus';

const pairKey = (dockerServerId: string, serverId: string) => `${dockerServerId}:${serverId}`;

/**
 * 개요의 같은 호스트 제안(ADR 0012). 이름이 같은 Docker 서버와 직접 연결 서버를 보이고, `서버 합치기`는 직접 연결 서버의 화면에서
 * Docker 서버를 고른 합치기 창을 연다. 확인 없이 합치지 않는다. `다른 호스트`는 서버에 기록되어 모든 사용자에게 다시 보이지 않는다.
 * 기록을 불러오지 못하면 제안을 모두 보인다(답을 모르는 쌍을 숨기지 않는다). 제안이 없으면 아무것도 그리지 않는다.
 */
export function SameHostSuggestions({ rows }: { rows: ServerRow[] }) {
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [dismissing, setDismissing] = useState<string | null>(null);
  // 숨긴 줄이 사라지면 포커스가 body로 떨어진다. 다음 제안의 `합치기`로, 남은 제안이 없으면 다음 섹션의 제목으로 옮긴다
  // (섹션이 통째로 사라지므로 숨기기 전에 그 제목을 잡아 둔다). 다음 섹션이 없으면 본문으로 간다.
  const [focusAfterDismiss, setFocusAfterDismiss] = useState<string | null | undefined>(undefined);
  const listRef = useRef<HTMLUListElement>(null);
  const nextHeading = useRef<HTMLElement | null>(null);
  useEffect(() => {
    let alive = true;
    api.getSameHostDismissals().then((pairs) => {
      if (alive) setDismissed(new Set((pairs ?? []).map((pair) => pairKey(pair.dockerServerId, pair.serverId))));
    }, () => {});
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (focusAfterDismiss === undefined) return;
    const next = focusAfterDismiss && listRef.current?.querySelector<HTMLElement>(`[data-merge="${CSS.escape(focusAfterDismiss)}"]`);
    const heading = nextHeading.current;
    if (next) next.focus();
    else if (heading?.isConnected) {
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      heading.focus();
    } else restoreFocus(null);
    setFocusAfterDismiss(undefined);
  }, [focusAfterDismiss]);
  const pairs = sameHostPairs(rows).filter(({ docker, direct }) => !dismissed.has(pairKey(docker.server.id, direct.server.id)));
  if (pairs.length === 0) return null;

  const dismiss = async (dockerServerId: string, serverId: string) => {
    const key = pairKey(dockerServerId, serverId);
    const keys = pairs.map(({ docker, direct }) => pairKey(docker.server.id, direct.server.id));
    const index = keys.indexOf(key);
    setDismissing(key);
    nextHeading.current = listRef.current?.closest('section')?.nextElementSibling?.querySelector<HTMLElement>('h2') ?? null;
    try {
      await api.dismissSameHost({ dockerServerId, serverId });
      setDismissed((current) => new Set(current).add(key));
      toast.success('이 제안을 숨겼습니다. 다른 사용자에게도 표시되지 않습니다.');
      setFocusAfterDismiss(keys[index + 1] ?? keys[index - 1] ?? null);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setDismissing(null);
    }
  };

  return (
    <Section label="같은 호스트로 보이는 서버" title="같은 호스트로 보이는 서버"
      description="이름이 같은 서버입니다. 같은 호스트라면 하나로 합치세요.">
      <ul ref={listRef} className="space-y-label">
        {pairs.map(({ docker, direct }) => {
          const key = pairKey(docker.server.id, direct.server.id);
          return (
            <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              {/* 두 서버 모두 연결 방식을 붙인다(한쪽만 붙이면 다른 쪽이 무엇인지 모른다). */}
              <p className="min-w-0 break-words type-body text-text">
                <span className="font-medium">{docker.server.name}</span>
                <span className="text-text-muted"> (Docker Collector) · </span>
                <span className="font-medium">{direct.server.name}</span>
                <span className="text-text-muted"> (직접 연결)</span>
              </p>
              <div className="flex gap-2">
                {/* 이름은 보이는 글자를 포함하고 방향을 말로 한다(`→`는 읽히지 않는다). */}
                <Button variant="secondary" size="sm" data-merge={key} aria-label={`${direct.server.name}에 ${docker.server.name} 서버 합치기`}
                  onClick={() => navigate(serverPath(direct.server.id), { state: { mergeFrom: docker.server.id } })}>서버 합치기</Button>
                <Button variant="quiet" size="sm" aria-label={`다른 호스트로 표시: ${docker.server.name}, ${direct.server.name}`} loading={dismissing === key}
                  onClick={() => void dismiss(docker.server.id, direct.server.id)}>다른 호스트</Button>
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
