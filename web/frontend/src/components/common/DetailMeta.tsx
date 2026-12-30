import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useBreakpoint } from '../../hooks/useMediaQuery';
import { ControlDefaultsContext } from './controlSize';

// 상세 화면 PageHeader의 `meta` 정본 (DESIGN.md §4.1 상세 헤더).
// 상태 줄(상태 + 상태를 바꾸는 액션 + 수시로 바뀌는 값)과 속성 목록(라벨 좌 / 값 우, 2열)을
// 나눈다. 모든 항목을 한 줄에 흘리던 이전 형태는 라벨·값·버튼이 같은 12px로 이어져
// 한 문장처럼 읽혔고, 라벨 위/값 아래 그리드는 시선이 칸마다 위아래로 오르내렸다.
export interface DetailMetaField {
  label: string;
  /** 값과, 그 값을 바꾸는 액션(ghost 버튼·Select)을 함께 둔다 */
  value: ReactNode;
}

interface DetailMetaProps {
  status?: ReactNode;
  inlineSummary?: boolean;
  /** 머리말 한 줄(DESIGN.md §4.7): 상태 줄의 묶음들 뒤에 접힘이 이어지고, 연결 줄은 접힘 안에 든다. 묶음에는 `STATUS_GROUP`을 준다. */
  oneLine?: boolean;
  /** 대상의 연결 방식 한 줄(대상 상세, DESIGN.md §4.7). 상태 줄 바로 아래, 접히는 속성 위라 좁은 화면에서도 늘 보인다. */
  connection?: ReactNode;
  fields?: DetailMetaField[];
  collapseOnMobile?: boolean;
  /** 접힌 속성 목록의 이름 — 대상이 서비스가 아니면(인프라 서버 등) 바꾼다 */
  collapseLabel?: string;
  /** 모든 폭에서 접는다(서버 탭의 패널). 요약 줄에 속성 이름을 함께 적어 펼치지 않고도 무엇이 있는지 보인다. */
  collapsed?: boolean;
}

const TOUCH_CONTROLS = {};
const COMPACT_CONTROLS = { size: 'sm' } as const;

export function DetailMeta({ status, connection, fields = [], collapseOnMobile = false, collapseLabel = '정보', collapsed = false, inlineSummary = false, oneLine = false }: DetailMetaProps) {
  // 조작 크기(터치 44px)는 화면 폭으로 고른다. 2열 배치는 놓인 자리의 폭(@container)으로 고른다: 머리말 오른쪽 칸(aside)이 폭을 나눠 쓴다.
  const narrow = !useBreakpoint('sm');
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const fieldList = fields.length > 0 ? (
    // 읽기 전용 행은 32px이다. 조작이 든 행은 조작 높이(넓은 화면 sm 32px, 터치 화면 44px)가 행을 정한다. 모든 행을 40/44px로 두면
    // 속성 6개가 264px를 차지해 390px에서 탭 본문이 첫 화면 밖으로 밀렸다(2026-12-18 점검 M).
    // 편집 중인 행(값 안의 `data-editing`)은 2열 전체 폭을 쓰고 라벨을 조작 위에 둔다. 값 칸(312px)에 가두면 선택지가 줄을 바꾸고,
    // 라벨이 높아진 행의 세로 가운데로 내려가 무엇을 고치는지 조작을 다 읽은 뒤에야 알았다.
    <ControlDefaultsContext.Provider value={narrow ? TOUCH_CONTROLS : COMPACT_CONTROLS}>
    <div className="@container">
    <dl className="grid max-w-4xl @lg:grid-cols-2 @lg:gap-x-12">
      {fields.map(field => (
        <div key={field.label} className="group/row flex min-h-8 min-w-0 items-center gap-x-3 sm:gap-x-4 has-[[data-editing]]:flex-col has-[[data-editing]]:items-stretch has-[[data-editing]]:gap-y-label has-[[data-editing]]:py-2 @lg:has-[[data-editing]]:col-span-2">
          <dt className="w-18 shrink-0 type-body text-text-faint sm:w-24 group-has-[[data-editing]]/row:w-auto group-has-[[data-editing]]/row:type-label group-has-[[data-editing]]/row:text-text">{field.label}</dt>
          {/* 값(주소, 키)은 자르지 않고 줄을 바꾼다. 상세 머리말 말고는 읽을 곳이 없다. */}
          <dd className="flex min-w-0 flex-1 items-center gap-3 wrap-anywhere type-body text-text">{field.value}</dd>
        </div>
      ))}
    </dl>
    </div>
    </ControlDefaultsContext.Provider>
  ) : null;
  const inline = inlineSummary || oneLine;
  const folds = collapsed || (collapseOnMobile && narrow);
  // `<details>`가 아니라 버튼과 내용으로 나눈다: 한 줄 머리말에서 details는 펼치면 통째로 다음 줄로 내려가, 누른 버튼이 줄 맨 앞으로 옮겨 갔다.
  // 버튼은 제자리에 남고 내용만 아래에서 한 줄 전체를 쓴다.
  const fieldsContent = fieldList && (folds ? <>
        <div className="max-w-full min-w-0">
          <button type="button" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(!open)}
            className={`${FOLD_SUMMARY} max-w-[calc(100%+1rem)] ${inline ? 'sm:min-h-5 type-caption text-text-muted' : ''}`}>
            <span className="shrink-0">{collapseLabel}</span>
            {/* 접힌 동안만 속성 이름을 적는다. 펼치면 바로 아래 라벨이 같은 말을 한다. 한 줄을 넘으면 자른다. */}
            {collapsed && !inline && !open && <span className="min-w-0 truncate type-caption text-text-muted"><span className="sr-only">: </span>{fields.map(field => field.label).join(', ')}</span>}
            <FoldChevron open={open} />
          </button>
        </div>
        <div id={contentId} hidden={!open} className="min-w-0 basis-full">
          {oneLine && connection}
          {fieldList}
        </div>
      </> : fieldList);
  if (oneLine) return <div className={STATUS_LINE}>{status}{fieldsContent}</div>;
  return (
    <div className="space-y-label">
      {status && <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-2 type-caption text-text-muted">{status}</div>}
      {inlineSummary
        ? <div className="flex flex-wrap items-center gap-x-4">{connection}{fieldsContent}</div>
        // 접힌 속성은 요약 줄의 높이(32px)가 이미 상태 줄과 띄운다. 거기에 8px을 더하면 상태 줄 → 요약 → 본문 간격이 비슷해져
        // 요약 줄이 어느 쪽에 속하는지 읽히지 않았다.
        : <>{connection}{fieldsContent && folds ? <div className={status && collapsed ? '-mt-label' : ''}>{fieldsContent}</div> : fieldsContent}</>}
    </div>
  );
}

/**
 * 한 줄 머리말. 묶음(직계 자식) 사이의 세로선은 묶음의 왼쪽 선이고, 줄이 바뀌어 줄 맨 앞에 온 선은 왼쪽 밖이라 잘려 보이지 않는다.
 * 왼쪽은 글자보다 4px 바깥에서 잘라 포커스 링이 남고, 위아래는 줄보다 높은 버튼(알림 켜기)의 채움과 링까지 남긴다.
 */
const STATUS_LINE = '-ml-3.5 flex min-h-5 min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2 type-caption text-text-muted [clip-path:inset(-12px_-4px_-12px_9px)] *:pl-3.5';
/** 앞 묶음과 세로선으로 나뉘는 묶음. 조작 묶음(알림 켜기)에는 주지 않는다. */
export const STATUS_GROUP = 'max-w-full min-w-0 border-l border-border';

/**
 * 접고 펴는 줄(`<details>`의 summary, DetailMeta의 버튼): 13/500 한 줄 + 오른쪽 꺾쇠, hover 채움. 브라우저 기본 ▼ 표지는 쓰지 않는다.
 * DetailMeta와 API 제외 경로처럼 상세 안의 접힘이 같은 모양이다. 꺾쇠는 `group`이 붙은 details에서 돌고, 버튼은 `open`을 넘긴다.
 */
export const FOLD_SUMMARY = '-mx-2 flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-2 type-label text-text transition-colors hover:bg-hover-fill active:bg-press-fill sm:min-h-8 [&::-webkit-details-marker]:hidden';

export function FoldChevron({ open = false }: { open?: boolean }) {
  return <ChevronDown className={`shrink-0 text-text-faint transition-transform group-open:rotate-180 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />;
}
