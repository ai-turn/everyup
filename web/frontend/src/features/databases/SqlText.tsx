import { sqlParts } from './databaseQueries';

/** 쿼리 글자. 키워드만 흐리게 두어 표와 열의 이름이 먼저 읽힌다. 한 낱말(Redis의 명령, Elasticsearch의 작업)은 대문자로 쓴다. */
export function SqlText({ text, wrap = false }: { text: string; wrap?: boolean }) {
  const parts = /^\w+$/.test(text.trim()) ? [{ text: text.toUpperCase(), keyword: false }] : sqlParts(text);
  return (
    <code className={`font-mono type-caption-stack text-text ${wrap ? 'block whitespace-pre-wrap wrap-anywhere' : 'block truncate'}`}>
      {parts.map((part, index) => part.keyword ? <span key={index} className="text-text-muted">{part.text}</span> : part.text)}
    </code>
  );
}
