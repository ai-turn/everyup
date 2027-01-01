import { DOT } from '../../utils/wordBreaks';

/**
 * 가운뎃점으로 이어진 짧은 사실을 좁은 칸에 쓸 때: 줄이 점에서 바뀌고 그때 점은 보이지 않는다(`메모리 80% 초과` / `5분 지속`).
 * 한 조각이 칸보다 길 때만 그 안에서 바뀐다. 조각마다 앞에 점을 두고 줄 머리의 점은 칸 밖으로 잘라 낸다.
 */
export function DotBreaks({ text }: { text: string }) {
  const parts = text.split(/\s·\s/);
  return parts.length < 2 ? text : (
    <span className="block overflow-x-clip">
      <span className="-ml-[0.8em] flex flex-wrap">
        {parts.map((part, i) => <span key={i} className="relative min-w-0 pl-[0.8em]">{i > 0 && <span className="absolute left-0 w-[0.8em] text-center">{DOT}</span>}{part}</span>)}
      </span>
    </span>
  );
}
