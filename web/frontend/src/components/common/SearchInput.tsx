// 아이콘이 붙은 검색 입력. 생김새와 동작은 Astryx PowerSearch(meta/astryx)를 참고했다:
// 한 줄 상자 안에 돋보기·입력·결과 수(스크린리더에 polite로 알림)·지우기가 흐른다.
// 테두리와 포커스 링은 래퍼가 갖는다 — 오른쪽 요소의 폭이 바뀌어도 입력 패딩을 손으로 맞출 필요가 없다
// (예전엔 호출부마다 `pr-10` + absolute 버튼을 얹었다).
// 한 글자 단축키(`/`로 포커스)는 없앴다: 수정키 없는 단축키는 끌 방법이 있어야 하고(WCAG 2.1.4), 음성 입력·한 손 키보드가 글자를 치다
// 검색으로 튀었다. 화면 이동과 검색은 Ctrl K(명령 팔레트)가 맡는다.

import { useRef, type ComponentPropsWithRef } from 'react';
import { IconButton } from './IconButton';
import { Search, X } from 'lucide-react';

interface SearchInputProps extends Omit<ComponentPropsWithRef<'input'>, 'type' | 'size'> {
  /** 무엇을 찾는지(`로그 메시지 검색`). placeholder는 예시라 이름이 될 수 없어서 반드시 준다. */
  'aria-label': string;
  /** 래퍼에 붙일 클래스 — 폭(`w-64`, `flex-1`)은 여기로 준다. */
  wrapperClassName?: string;
  /** sm: 넓은 화면에서 32px(목록 탭 줄). 터치 화면은 44px 그대로다. */
  size?: 'sm' | 'md';
  /** 값이 있을 때 안쪽 오른쪽에 지우기(✕)를 둔다. 누르면 이 콜백을 부르고 입력에 포커스를 돌려준다. */
  onClear?: () => void;
  /**
   * 검색 결과 요약. 검색어가 있을 때만 보인다 — 전체 수는 목록 제목 줄이 이미 말한다.
   * 숫자면 `N개`, 문자열이면 그대로(무엇을 셌는지 숫자만으로 모호할 때). 바뀌면 스크린리더에 polite로 알린다.
   */
  resultCount?: number | string;
}

export function SearchInput({ wrapperClassName = '', className = '', onClear, resultCount, size = 'md', ref, ...props }: SearchInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasValue = props.value !== undefined ? String(props.value) !== '' : false;

  const setRefs = (node: HTMLInputElement | null) => {
    inputRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };

  return (
    // 바탕·경계·포커스는 다른 입력과 같은 `field`(index.css)다. 포커스는 래퍼의 :focus-within이 경계 + 후광으로 그린다.
    // 입력 자신의 외곽선은 래퍼 안에 갇혀 이중 링이 되므로 끈다. 돋보기 쪽 여백은 다른 입력의 글자 쪽(12px)보다 2px 좁다(Button 아이콘 쪽과 같은 규칙).
    <div
      className={
        `flex h-11 ${size === 'sm' ? 'sm:h-8' : 'sm:h-10'} w-full min-w-0 items-center gap-2 rounded-control field ps-2.5 pe-1 ` +
        wrapperClassName
      }
    >
      <Search className="pointer-events-none text-text-faint" />
      <input
        ref={setRefs}
        type="text"
        className={
          'peer h-full min-w-0 flex-1 bg-transparent text-sm max-sm:text-base text-text placeholder:text-text-faint ' +
          `focus-visible:outline-none ${className}`
        }
        {...props}
      />
      {resultCount !== undefined && (
        <span aria-live="polite" className="shrink-0 whitespace-nowrap type-caption tabular-nums text-text-muted">
          {hasValue ? (typeof resultCount === 'number' ? `${resultCount.toLocaleString()}개` : resultCount) : ''}
        </span>
      )}
      {/* 32px 상자(sm)에서는 지우기를 24px로 줄여 사방 4px 안쪽에 둔다. 모서리도 바깥(10px)에서 4px 들어간 6px이다. */}
      {onClear && hasValue && (
        <IconButton icon={X} label="검색어 지우기" tone="quiet" size="sm" className={size === 'sm' ? 'sm:h-6 sm:w-6 sm:rounded-md' : ''}
          onClick={() => { onClear(); inputRef.current?.focus(); }} />
      )}
    </div>
  );
}
