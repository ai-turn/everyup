import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { Toaster, resolveValue, toast as toastApi, useToasterStore, type Toast } from 'react-hot-toast';
import { CircleCheck, CircleX, X } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';

// popover의 기본 모양(가운데, 테두리, 바탕)을 지운다. 크기 0이고 넘침을 보이게 두어 안의 fixed 토스트가 화면 기준으로 선다.
const POPOVER_RESET = { inset: 0, margin: 0, width: 0, height: 0, overflow: 'visible', border: 0, padding: 0, background: 'transparent' } as const;

/** 한 번에 띄우는 토스트 수. 넘치면 오래된 것부터 닫는다. */
const MAX_SHOWN = 3;

// 네이티브 <dialog>는 언제나 비네이티브 모달 패널(FormSidePanel 오버레이·시트, TracePanel)보다 위다(DESIGN.md §7 겹침 순서).
function topModal(): HTMLElement | null {
  const last = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].pop() ?? null;
  return last('dialog[open]') ?? last('[data-modal-panel]');
}

const isOpen = (host: HTMLElement) => host.isConnected && (host instanceof HTMLDialogElement ? host.open : host.matches('[data-modal-panel]'));

function messageOf(toast: Toast) {
  return resolveValue(toast.message, toast);
}

function ToastIcon({ type }: { type: Toast['type'] }) {
  return type === 'error'
    ? <CircleX aria-hidden="true" className="icon-lead text-crit-text" />
    : <CircleCheck aria-hidden="true" className="icon-lead text-ok-text" />;
}

/** 떠 있는 토스트 한 장. 읽기는 아래의 늘 있는 상태 영역이 맡으므로 카드 자체에는 역할을 두지 않는다. */
function ToastCard({ toast }: { toast: Toast }) {
  return (
    <div className={`flex w-[min(24rem,calc(100vw-2rem))] items-start gap-2 rounded-control surface-float py-2.5 pl-3 type-body text-text transition-[opacity,translate] ease-out starting:translate-y-2 starting:opacity-0 ${
      toast.type === 'error' ? 'pr-1.5' : 'pr-3'
    } ${toast.visible ? 'duration-200' : 'pointer-events-none translate-y-2 opacity-0 duration-150'}`}>
      <ToastIcon type={toast.type} />
      <p className="min-w-0 flex-1 break-words">{messageOf(toast)}</p>
      {/* 실패는 저절로 사라지지 않는다(WCAG 2.2.1, DESIGN.md §7). 툴팁은 popover 밑에 깔리므로 IconButton 대신 맨 버튼이다. */}
      {toast.type === 'error' && (
        <button type="button" aria-label="메시지 닫기" onClick={() => toastApi.dismiss(toast.id)}
          className="-my-1.5 inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors hover:bg-text/10 hover:text-text active:bg-text/15">
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/**
 * 토스트는 겹침 순서의 맨 위다(DESIGN.md §7). 네이티브 모달 <dialog>는 z-index와 상관없이 브라우저의 맨 위 층(top layer)에
 * 그려져, 그 안에서 저장에 실패해도 오류 토스트가 대화 상자와 배경 뒤에 숨었다. 그래서 토스트 묶음을 popover로 같은 맨 위 층에
 * 올리고, 새 토스트가 뜰 때마다 다시 열어 그 사이 열린 대화 상자보다 위에 둔다(맨 위 층은 연 순서대로 쌓인다).
 *
 * 모달 대화 상자가 열려 있는 동안 생긴 토스트는 띄우지 않고 그 창 맨 아래에 문단으로 넣는다(실패는 role=alert). 모달 밖은
 * inert라 떠 있는 토스트는 화면 낭독기가 읽지 못하고 닫기 버튼도 누를 수 없었으며, 창의 제목·체크박스를 덮었다.
 * 창이 닫히면 그 문단도 닫는다(사용자가 창 안에서 이미 보았다). 같은 틱에 창을 닫으며 띄운 토스트는 창이 이미 없으므로 떠 있다.
 *
 * 비네이티브 모달 패널(`data-modal-panel`)도 같다: 패널 안의 결과는 패널 맨 아래 문단이고, 패널을 열기 전부터 떠 있던 토스트는
 * 패널이 열린 동안 숨었다가 닫으면 다시 보인다(index.css `toast-layer`). 떠 있으면 넓은 패널의 왼쪽 아래 입력 칸을 덮었다.
 *
 * 떠 있는 토스트의 낭독은 늘 그려 둔 상태 영역(role=status) 하나가 맡는다. 토스트마다 새로 생기는 영역은 읽히지 않는 일이 많다.
 */
export function ToastLayer(props: ComponentProps<typeof Toaster>) {
  const layer = useRef<HTMLDivElement>(null);
  // 자리는 주 조작이 없는 곳이다(DESIGN.md §7 토스트). 주 액션은 언제나 오른쪽 끝(머리말, 대화 상자·패널 바닥, 고정 제출 바)이라
  // 넓은 화면은 본문 왼쪽 아래(사이드바 w-66 다음), 하단 내비가 있는 lg 미만은 위 가운데다. 오른쪽 위는 머리말의 주 버튼을 덮었다.
  // 글자 확대를 따르도록 rem으로 잰다(CSS의 lg와 같은 기준).
  const wide = useMediaQuery('(min-width: 64rem)');
  const { toasts } = useToasterStore();
  const [hosts, setHosts] = useState<ReadonlyMap<string, HTMLElement>>(new Map());
  const seen = useRef(new Set<string>());
  const [announcement, setAnnouncement] = useState('');

  // 새 토스트가 생긴 순간 모달이 열려 있으면 그 창에 묶는다. 그리기 전에 정해야 떠 있는 토스트가 한 번 번쩍이지 않는다.
  useLayoutEffect(() => {
    const fresh = toasts.filter((toast) => !seen.current.has(toast.id));
    if (fresh.length === 0) return;
    fresh.forEach((toast) => seen.current.add(toast.id));
    const dialog = topModal();
    if (!dialog) return;
    // 같은 창의 지난 문단은 새 결과로 바꾼다(다시 시도가 또 실패하면 줄이 쌓이지 않게).
    const replaced = [...hosts].filter(([, host]) => host === dialog).map(([id]) => id);
    replaced.forEach((id) => toastApi.dismiss(id));
    setHosts((current) => {
      const next = new Map(current);
      replaced.forEach((id) => next.delete(id));
      fresh.forEach((toast) => next.set(toast.id, dialog));
      return next;
    });
  }, [toasts]); // eslint-disable-line react-hooks/exhaustive-deps

  // 창이 닫히면(떼어지거나 open이 빠지면) 그 창의 문단도 닫는다. 묶인 토스트가 있을 때만 지켜본다.
  useEffect(() => {
    if (hosts.size === 0) return;
    const check = () => {
      const closed = new Set([...hosts].filter(([, host]) => !isOpen(host)).map(([id]) => id));
      if (closed.size === 0) return;
      // 패널은 저장에 성공한 뒤 주소를 바꾸며 한 박자 늦게 닫히기도 한다. 그 성공은 닫지 않고 떠 있는 토스트로 돌려 둔다.
      toasts.filter((toast) => closed.has(toast.id) && (toast.type === 'error' || hosts.get(toast.id) instanceof HTMLDialogElement))
        .forEach((toast) => toastApi.dismiss(toast.id));
      setHosts((current) => new Map([...current].filter(([id]) => !closed.has(id))));
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'data-modal-panel'] });
    check();
    return () => observer.disconnect();
  }, [hosts, toasts]);

  const floating = toasts.filter((toast) => toast.visible && !hosts.has(toast.id));
  const newest = floating[0];
  const newestText = newest ? messageOf(newest) : null;
  const shown = floating.map((toast) => toast.id).join();

  // 늘 열어 둔다. 닫힌 popover(display: none) 안에서 뜬 토스트는 높이를 0으로 재서 보이지 않는다(react-hot-toast는 잰 높이가 있어야 그린다).
  useEffect(() => {
    const element = layer.current;
    if (!element || typeof element.showPopover !== 'function') return;
    if (element.matches(':popover-open')) element.hidePopover();
    element.showPopover();
  }, [shown]);

  // 너무 많이 쌓이면 오래된 것부터 닫는다(store는 새것이 앞이다).
  useEffect(() => {
    floating.slice(MAX_SHOWN).forEach((toast) => toastApi.dismiss(toast.id));
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // 같은 문장이 이어져도(복사 두 번) 다시 읽히도록 비웠다가 채운다.
  useEffect(() => {
    if (!newest || typeof newestText !== 'string') return;
    const clear = window.setTimeout(() => setAnnouncement(''), 0);
    const timer = window.setTimeout(() => setAnnouncement(newestText), 60);
    return () => { window.clearTimeout(clear); window.clearTimeout(timer); };
  }, [newest?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const byDialog = new Map<HTMLElement, Toast[]>();
  toasts.forEach((toast) => {
    const dialog = hosts.get(toast.id);
    if (dialog && toast.visible) byDialog.set(dialog, [...(byDialog.get(dialog) ?? []), toast]);
  });

  return (
    <>
      <div ref={layer} popover="manual" className="z-toast toast-layer" style={POPOVER_RESET}>
        <Toaster position={wide ? 'bottom-left' : 'top-center'} containerClassName="lg:!left-[calc(var(--spacing)*66+1rem)]" {...props}>
          {(toast) => (hosts.has(toast.id) ? <span hidden /> : <ToastCard toast={toast} />)}
        </Toaster>
        <div role="status" className="sr-only">{announcement}</div>
      </div>
      {[...byDialog].map(([dialog, list], index) => createPortal(
        <div className={`flex-none space-y-label border-t border-border py-3 ${dialog instanceof HTMLDialogElement ? 'px-6' : 'px-5'}`}>
          {list.map((toast) => (
            <p key={toast.id} role={toast.type === 'error' ? 'alert' : 'status'} className="flex items-start gap-1.5 type-body text-text">
              <ToastIcon type={toast.type} />
              <span className="min-w-0 break-words">{messageOf(toast)}</span>
            </p>
          ))}
        </div>,
        dialog,
        String(index),
      ))}
    </>
  );
}
