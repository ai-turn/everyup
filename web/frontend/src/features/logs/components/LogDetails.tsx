import { useState } from 'react';
import { ChartGantt } from 'lucide-react';
import { Button, FOLD_ABOVE, FOLD_SUMMARY, FoldChevron, HEAD_CELL, HEAD_CELL_END, HIDE_BELOW, NoValue, Tooltip, Truncate } from '../../../components/common';
import { formatClockMs } from '../../../utils/incidentFormat';
import { hasSelectionIn } from '../../../utils/tableRowLink';
import { statusClass } from '../../api-requests/useRequestQuery';
import { FIELD_LABEL, STACK, type compareLogs, type LogField } from '../logFields';

type Details = ReturnType<typeof compareLogs>;
type OnFilter = (key: string, value: string) => void;

/** 접힌 채 보이는 표의 줄과 코드 상자의 줄. */
const ROWS = 5;
const LINES = 12;

/** 정해진 값은 한국어 이름, 나머지 속성은 원래 이름이다. */
function FieldName({ name }: { name: string }) {
  return FIELD_LABEL[name] ?? <span className="font-mono wrap-anywhere">{name}</span>;
}

/**
 * 값 하나. 로그 속성에서 온 값은 누르면 그 값으로 로그를 거르고, 평소에는 글자로 보인다.
 * button 요소가 아니라 role=button인 글자다: button 안의 글자는 끌어서 고를 수 없어 값을 복사하지 못한다.
 */
function FieldValue({ field: { key, value, filter }, truncate = false, onFilter }: { field: LogField; truncate?: boolean; onFilter: OnFilter }) {
  const look = `font-mono ${key === 'status' ? statusClass(Number(value)) : 'text-text'}`;
  if (!filter) return truncate ? <Truncate text={value} className={look} /> : <span className={`${look} wrap-anywhere`}>{value}</span>;
  const apply = () => onFilter(filter.key, filter.value);
  return (
    <Tooltip content={`${filter.key}=${filter.value}인 로그만 보기`} placement="bottom">
      <span
        role="button"
        tabIndex={0}
        className={`${look} ${truncate ? 'block truncate' : 'wrap-anywhere'} -my-0.5 cursor-pointer rounded-sm py-0.5 underline-offset-3 hover:underline focus-visible:underline max-sm:-my-3 max-sm:py-3`}
        onClick={(e) => { if (!hasSelectionIn(e.currentTarget)) apply(); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); apply(); } }}
      >{value}</span>
    </Tooltip>
  );
}

/** 스택 트레이스와 여러 줄인 값. 줄바꿈과 들여쓰기를 지키고, 상자 안에 스크롤을 만들지 않는다. */
function CodeBlock({ field, at }: Details['blocks'][number]) {
  const [all, setAll] = useState(false);
  const lines = field.value.trimEnd().split('\n');
  const stack = field.key === STACK;
  return (
    <div className="space-y-intra">
      {/* 스택 트레이스는 모양으로 알 수 있다. 로그마다 다르면 어느 로그의 것인지 쓴다. */}
      <p className={stack && !at ? 'sr-only' : 'type-caption text-text-muted'}>
        {stack ? '스택 트레이스' : <FieldName name={field.key} />}{at && ` (${formatClockMs(at)})`}
      </p>
      <pre className="surface-sunken cell px-3 font-mono text-xs/5 whitespace-pre-wrap wrap-anywhere text-text-muted">{(all ? lines : lines.slice(0, LINES)).join('\n')}</pre>
      {lines.length > LINES && <ShowAll all={all} label={`모두 보기 (${lines.length}줄)`} onToggle={() => setAll(v => !v)} />}
    </div>
  );
}

function ShowAll({ all, label, onToggle }: { all: boolean; label: string; onToggle: () => void }) {
  return <Button variant="ghost" size="sm" className="-ml-3" aria-expanded={all} onClick={onToggle}>{all ? '접기' : label}</Button>;
}

/** 로그마다 다른 값. API 요청 탭의 펼친 요청(GroupRequests)과 같은 모양이고, 좁으면 값이 시각 아래로 접힌다. */
function RepeatTable({ details: { rows, columns, manyTraces }, onOpenTrace, onFilter }: { details: Details; onOpenTrace: (traceId: string) => void; onFilter: OnFilter }) {
  const [all, setAll] = useState(false);
  const wide = columns.length > 2;
  const hide = HIDE_BELOW[wide ? '@3xl' : '@xl'], fold = FOLD_ABOVE[wide ? '@3xl' : '@xl'];
  const line = 'flex min-h-8 items-center max-sm:min-h-11';
  const value = (row: Details['rows'][number], key: string) => {
    const field = row.fields.get(key);
    return field ? <FieldValue field={field} truncate onFilter={onFilter} /> : <NoValue reason="값 없음" />;
  };
  return (
    <div>
      <table aria-label="반복된 로그" className={`w-full table-fixed border-b border-border type-caption ${wide ? '' : columns.length > 1 ? 'max-w-3xl' : 'max-w-xl'}`}>
        <thead><tr>
          <th scope="col" className={`${HEAD_CELL} pl-0 ${wide ? '@3xl:w-32' : columns.length ? '@xl:w-32' : ''}`}>시각</th>
          {columns.map(key => <th key={key} scope="col" className={`${HEAD_CELL} ${hide}`}><FieldName name={key} /></th>)}
          {manyTraces && <th scope="col" className={`${HEAD_CELL_END} w-28 pr-0`}><span className="sr-only">트레이스</span></th>}
        </tr></thead>
        <tbody>{(all ? rows : rows.slice(0, ROWS)).map(row => {
          const { id, createdAt, traceId } = row.log;
          const time = formatClockMs(createdAt);
          return <tr key={id} className="border-t border-border align-top">
            <td className="py-1.5 pr-4">
              <span className={`${line} font-mono tabular-nums text-text-muted`}>{time}</span>
              {columns.length > 0 && <dl className={`space-y-intra pb-1.5 ${fold}`}>{columns.map(key => <div key={key} className="flex gap-x-2">
                <dt className="shrink-0 text-text-muted"><FieldName name={key} /></dt><dd className="min-w-0">{value(row, key)}</dd>
              </div>)}</dl>}
            </td>
            {columns.map(key => <td key={key} className={`px-4 py-1.5 ${hide}`}><div className={line}><div className="min-w-0">{value(row, key)}</div></div></td>)}
            {manyTraces && <td className="py-1.5"><div className={`${line} justify-end`}>
              {traceId ? <Button variant="ghost" size="sm" className="-mr-3" aria-haspopup="dialog" aria-label={`${time} 트레이스`} onClick={() => onOpenTrace(traceId)}><ChartGantt />트레이스</Button>
                : <NoValue reason="트레이스 없음" />}
            </div></td>}
          </tr>;
        })}</tbody>
      </table>
      {rows.length > ROWS && <div className="pt-2"><ShowAll all={all} label={`모두 보기 (${rows.length}개)`} onToggle={() => setAll(v => !v)} /></div>}
    </div>
  );
}

/** 펼친 로그: 모두 같은 값 → 코드 상자 → 로그마다 다른 값 → 원본 JSON. */
export function LogDetails({ details, onOpenTrace, onFilterAttribute }: {
  details: Details;
  onOpenTrace: (traceId: string) => void;
  onFilterAttribute: OnFilter;
}) {
  const { shared, blocks, hasTable, raw } = details;
  return (
    <div className="space-y-lead">
      {shared.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {shared.map(field => (
            <div key={field.key} className="max-w-full min-w-0">
              <dt className="type-caption text-text-muted"><FieldName name={field.key} /></dt>
              <dd className="mt-intra font-mono text-sm"><FieldValue field={field} onFilter={onFilterAttribute} /></dd>
            </div>
          ))}
        </dl>
      )}
      {blocks.map(block => <CodeBlock key={block.field.key} {...block} />)}
      {hasTable && <RepeatTable details={details} onOpenTrace={onOpenTrace} onFilter={onFilterAttribute} />}
      {raw && <details className="group">
        <summary className={FOLD_SUMMARY}>원본 JSON<FoldChevron /></summary>
        <pre className="mt-intra text-xs/5 font-mono text-text-muted surface-sunken px-3 cell whitespace-pre-wrap break-all">{JSON.stringify(raw, null, 2)}</pre>
      </details>}
    </div>
  );
}
