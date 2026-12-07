import type { ReactNode, SVGProps } from 'react';
import { Bell, Mail, Webhook } from 'lucide-react';

// lucide-react에는 브랜드 로고가 없어 직접 그린다. 크기 단계는 lucide와 같다(기본 16, 머리·타일 20 — DESIGN.md §4.1 아이콘).
// 옆의 Lucide 아이콘과 같은 선형이다: 24 격자, 둥근 끝, 선은 크기와 상관없이 1.5px(main.tsx의 LucideProvider와 같은 값).
// 이전에는 채움형이라 같은 줄의 Lucide 선 아이콘보다 무거웠다(소유자 결정 5).
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const STROKE_PX = 1.5;

function LineGlyph({ size = 16, className = '', children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={(STROKE_PX * 24) / size}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      {...props}
    >
      {children}
    </svg>
  );
}

/** Telegram — 동그라미 안의 종이비행기. 버튼의 `Send`(종이비행기만)와 갈리도록 동그라미를 둔다. */
export function IconTelegram(props: IconProps) {
  return (
    <LineGlyph {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M6.5 11.6 16.8 7.5l-1.9 9.3-4.3-3.1" />
      <path d="m16.8 7.5-6.2 6.2-.5 3.2-1.2-3.8" />
    </LineGlyph>
  );
}

/** Discord — Clyde 얼굴의 윤곽과 두 눈. */
export function IconDiscord(props: IconProps) {
  return (
    <LineGlyph {...props}>
      <path d="m8.2 17.2-1.1 2.3C5.2 19 3.6 18.2 2.2 17c-.4-4.2.6-8 3-11.5 1.3-.6 2.6-1 4-1.2l.7 1.3a12 12 0 0 1 4.2 0l.7-1.3c1.4.2 2.7.6 4 1.2 2.4 3.5 3.4 7.3 3 11.5-1.4 1.2-3 2-4.9 2.5l-1.1-2.3" />
      <path d="M7.6 16.4c2.9 1.3 5.9 1.3 8.8 0" />
      <circle cx="9" cy="12.4" r="1" />
      <circle cx="15" cy="12.4" r="1" />
    </LineGlyph>
  );
}

/** Slack — 풍차 로고의 네 막대와 네 끝 칸. */
export function IconSlack(props: IconProps) {
  return (
    <LineGlyph {...props}>
      <rect width="3" height="8" x="13" y="2" rx="1.5" />
      <path d="M19 8.5V10h1.5A1.5 1.5 0 1 0 19 8.5" />
      <rect width="3" height="8" x="8" y="14" rx="1.5" />
      <path d="M5 15.5V14H3.5A1.5 1.5 0 1 0 5 15.5" />
      <rect width="8" height="3" x="14" y="13" rx="1.5" />
      <path d="M15.5 19H14v1.5a1.5 1.5 0 1 0 1.5-1.5" />
      <rect width="8" height="3" x="2" y="8" rx="1.5" />
      <path d="M8.5 5H10V3.5A1.5 1.5 0 1 0 8.5 5" />
    </LineGlyph>
  );
}

/**
 * 채널 타입에 맞는 아이콘 컴포넌트를 반환하는 헬퍼. 브랜드가 아닌 유형(Webhook·이메일·ntfy)은 Lucide 아이콘이다.
 */
export function ChannelIcon({ type, size = 16, className }: { type: string; size?: number; className?: string }) {
  switch (type) {
    case 'telegram':
      return <IconTelegram size={size} className={className} />;
    case 'discord':
      return <IconDiscord size={size} className={className} />;
    case 'slack':
      return <IconSlack size={size} className={className} />;
    case 'email':
      return <Mail size={size} className={className} aria-hidden="true" />;
    case 'ntfy':
      return <Bell size={size} className={className} aria-hidden="true" />;
    default:
      return <Webhook size={size} className={className} aria-hidden="true" />;
  }
}
